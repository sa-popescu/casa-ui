import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type SharedAppConfigurationsDocument,
} from '../../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';

/**
 * The household's choices about the appliance list, kept in Casa UI's shared
 * app configuration under 'equipment.appliances': which devices are left off
 * it (the milk maker nobody uses, a plug that only feeds a lamp). Everyone
 * reads it; a Home Assistant administrator changes it.
 */

export const APPLIANCES_APP_ID = 'equipment.appliances';
const CONFIG_VERSION = 1;
const MAX_HIDDEN = 200;

export type ApplianceSettings = { hidden: string[] };

export function parseApplianceSettings(value: unknown): ApplianceSettings {
  if (typeof value !== 'object' || value === null) return { hidden: [] };
  const hidden = (value as Record<string, unknown>).hidden;
  return {
    hidden: Array.isArray(hidden)
      ? [...new Set(hidden.filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)))].slice(0, MAX_HIDDEN)
      : [],
  };
}

export function serializeApplianceSettings(settings: ApplianceSettings) {
  return { version: CONFIG_VERSION, hidden: parseApplianceSettings(settings).hidden };
}

type State = { loaded: boolean; settings: ApplianceSettings; revision: number | null };

function readSettings(document: SharedAppConfigurationsDocument | null) {
  return parseApplianceSettings(document?.apps[APPLIANCES_APP_ID]);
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
  const [state, setState] = useState<State>({ loaded: false, settings: { hidden: [] }, revision: null });
  const [saveFailed, setSaveFailed] = useState(false);
  const optionsRef = useRef({ connected, callApi, canConfigure, userId });
  optionsRef.current = { connected, callApi, canConfigure, userId };
  const stateRef = useRef(state);
  stateRef.current = state;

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
      setState({ loaded: true, settings: readSettings(result.document), revision: result.document.revision });
    } else if (result.status === 'empty') {
      setState({ loaded: true, settings: { hidden: [] }, revision: null });
    } else {
      // Offline or refused: what was read before stays; the list shows everything otherwise.
      setState((current) => ({ ...current, loaded: true }));
    }
  }, []);

  useEffect(() => {
    if (!connected || !callApi) return;
    void load();
  }, [callApi, connected, load]);

  /** Shows or hides one appliance; false when Home Assistant did not take it. */
  const setHidden = useCallback(async (applianceId: string, hidden: boolean) => {
    setSaveFailed(false);
    const change = (current: ApplianceSettings): ApplianceSettings => {
      const rest = current.hidden.filter((id) => id !== applianceId);
      return { hidden: hidden ? [...rest, applianceId] : rest };
    };
    const repository = repositoryRef.current;
    const attempt = (settings: ApplianceSettings, revision: number | null) =>
      repository.saveAppConfiguration(APPLIANCES_APP_ID, serializeApplianceSettings(change(settings)), revision, optionsRef.current.userId);
    let result = await attempt(stateRef.current.settings, stateRef.current.revision);
    if (result.status === 'conflict') {
      const current = result.current;
      result = await attempt(readSettings(current), current ? current.revision : null);
    }
    if (result.status === 'saved') {
      setState({ loaded: true, settings: readSettings(result.document), revision: result.document.revision });
      return true;
    }
    console.warn('[CasaUI:equipment] the appliance list was not saved', result.status);
    setSaveFailed(true);
    return false;
  }, []);

  return { loaded: state.loaded, hidden: state.settings.hidden, setHidden, saveFailed };
}
