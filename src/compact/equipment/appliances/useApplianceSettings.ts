import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type SharedAppConfigurationsDocument,
} from '../../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import {
  EMPTY_APPLIANCE_SETTINGS,
  isNewerApplianceDocument,
  parseApplianceSettings,
  serializeApplianceSettings,
  type ApplianceSettings,
} from '../profiles/applianceSettings';

/**
 * The household's choices about appliances, kept in Casa UI's shared app
 * configuration under 'equipment.appliances' (profiles/applianceSettings.ts):
 * which devices are left off the list (the milk maker nobody uses), the
 * profiles' changes, the profile a device is, what counts as an appliance.
 * Everyone reads it; a Home Assistant administrator changes it.
 *
 * A change is a function of the settings as they are now, so two people
 * changing different things at once both keep theirs. A change may say what
 * it was based on (`unchanged`): when someone else changed that very thing
 * meanwhile, nothing is written and the answer is 'conflict'.
 */

export const APPLIANCES_APP_ID = 'equipment.appliances';

export type ApplianceSettingsChange = (current: ApplianceSettings) => ApplianceSettings;
export type ApplianceSaveResult = 'saved' | 'conflict' | 'failed';

type State = { loaded: boolean; settings: ApplianceSettings; revision: number | null; newer: boolean };

// The Dispozitive page and the shell (new appliance notices) each use this
// hook: what one reads or saves, the others take, so they never disagree.
const peers = new Set<(state: State) => void>();

function readDocument(document: SharedAppConfigurationsDocument | null) {
  const stored = document?.apps[APPLIANCES_APP_ID];
  return { settings: parseApplianceSettings(stored), newer: isNewerApplianceDocument(stored) };
}

export function useApplianceSettings({
  connected,
  callApi,
  canConfigure,
  userId,
}: {
  connected: boolean;
  callApi: DashboardHaApiCaller | undefined;
  canConfigure: boolean;
  userId: string;
}) {
  const [state, setState] = useState<State>({ loaded: false, settings: EMPTY_APPLIANCE_SETTINGS, revision: null, newer: false });
  const [saveFailed, setSaveFailed] = useState(false);
  const optionsRef = useRef({ connected, callApi, canConfigure, userId });
  optionsRef.current = { connected, callApi, canConfigure, userId };
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Takes a state read from Home Assistant, and hands it to the hook's other users. */
  const take = useCallback((next: State) => {
    setState(next);
    peers.forEach((peer) => peer !== setState && peer(next));
  }, []);
  useEffect(() => {
    peers.add(setState);
    return () => {
      peers.delete(setState);
    };
  }, []);

  const repositoryRef = useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => {
        const call = optionsRef.current.callApi;
        return call ? call(message, options) : Promise.reject(new Error('Home Assistant is not connected.'));
      },
      isConnected: () => optionsRef.current.connected && optionsRef.current.callApi !== undefined,
      canManage: () => optionsRef.current.canConfigure,
    }),
  );

  const load = useCallback(async () => {
    const result = await repositoryRef.current.load();
    if (result.status === 'found') {
      take({ loaded: true, ...readDocument(result.document), revision: result.document.revision });
    } else if (result.status === 'empty') {
      take({ loaded: true, settings: EMPTY_APPLIANCE_SETTINGS, revision: null, newer: false });
    } else {
      // Offline or refused: what was read before stays; the list shows everything otherwise.
      setState((current) => ({ ...current, loaded: true }));
    }
  }, [take]);

  useEffect(() => {
    if (!connected || !callApi) return;
    void load();
  }, [callApi, connected, load]);

  const save = useCallback(
    async (change: ApplianceSettingsChange, unchanged?: (latest: ApplianceSettings) => boolean): Promise<ApplianceSaveResult> => {
      setSaveFailed(false);
      // A document from a newer Casa UI is never written back by an older one.
      if (stateRef.current.newer) {
        setSaveFailed(true);
        return 'failed';
      }
      const repository = repositoryRef.current;
      const attempt = (settings: ApplianceSettings, revision: number | null) =>
        repository.saveAppConfiguration(APPLIANCES_APP_ID, serializeApplianceSettings(change(settings)), revision, optionsRef.current.userId);
      let result = await attempt(stateRef.current.settings, stateRef.current.revision);
      // The revision counts every app's changes, so most conflicts are about
      // something else: the change is laid over what is there now.
      for (let retry = 0; retry < 2 && result.status === 'conflict'; retry += 1) {
        const latest = readDocument(result.current);
        const revision = result.current ? result.current.revision : null;
        if (latest.newer) break;
        if (unchanged && !unchanged(latest.settings)) {
          take({ loaded: true, ...latest, revision });
          return 'conflict';
        }
        result = await attempt(latest.settings, revision);
      }
      if (result.status === 'saved') {
        take({ loaded: true, ...readDocument(result.document), revision: result.document.revision });
        return 'saved';
      }
      console.warn('[CasaUI:equipment] the appliance settings were not saved', result.status);
      setSaveFailed(true);
      return 'failed';
    },
    [take],
  );

  /** Shows or hides one appliance; false when Home Assistant did not take it. */
  const setHidden = useCallback(
    async (applianceId: string, hidden: boolean) => {
      const result = await save((current) => {
        const rest = current.hidden.filter((id) => id !== applianceId);
        return { ...current, hidden: hidden ? [...rest, applianceId] : rest };
      });
      return result === 'saved';
    },
    [save],
  );

  return {
    loaded: state.loaded,
    settings: state.settings,
    hidden: state.settings.hidden,
    // Written by a newer Casa UI: shown, not changed from here.
    readOnly: state.newer,
    save,
    setHidden,
    saveFailed,
  };
}
