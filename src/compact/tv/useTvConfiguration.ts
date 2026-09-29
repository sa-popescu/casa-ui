import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type AppConfigurationSaveResult,
  type SharedAppConfigurationsDocument,
} from '../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { hasLegacyTvServiceFields, parseTvConfig, serializeTvConfig, TV_APP_ID, type TvConfig } from './tvModel';
import { readDeviceTvFavourites, writeDeviceTvFavourites } from './tvStorage';

/**
 * The household's TV favourites, kept in Casa UI's shared app configuration
 * in Home Assistant under 'tv.digitv'. Everyone reads them; only a Home
 * Assistant administrator can write, so the others keep their favourites on
 * their own device.
 *
 * Nothing else is set up here any more: Home Assistant finds the DigiTV
 * add-on and holds its token itself. An entry from before that still carries
 * the add-on's address and token is rewritten without them the first time an
 * administrator opens the page.
 */

export type TvConfigurationStatus = 'loading' | 'ready' | 'offline' | 'unavailable';
export type TvSaveOutcome = 'saved' | 'conflict' | 'unauthorized' | 'offline' | 'error';

type Options = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  canConfigure: boolean;
  userId: string;
};

type State = { status: TvConfigurationStatus; config: TvConfig | null; revision: number | null };

const FAVOURITES_SAVE_DELAY_MS = 600;

function readConfig(document: SharedAppConfigurationsDocument | null) {
  return document ? parseTvConfig(document.apps[TV_APP_ID]) : null;
}

function outcomeOf(result: AppConfigurationSaveResult): TvSaveOutcome {
  if (result.status === 'unsupported') return 'error';
  return result.status;
}

export function useTvConfiguration({ connected, callApi, canConfigure, userId }: Options) {
  const [state, setState] = useState<State>({ status: 'loading', config: null, revision: null });
  const [deviceFavourites, setDeviceFavourites] = useState<string[] | null>(readDeviceTvFavourites);
  const [pendingFavourites, setPendingFavourites] = useState<string[] | null>(null);
  const [favouritesFailed, setFavouritesFailed] = useState(false);

  const optionsRef = useRef({ connected, callApi, canConfigure, userId });
  optionsRef.current = { connected, callApi, canConfigure, userId };
  const stateRef = useRef(state);
  stateRef.current = state;
  const savingRef = useRef(false);
  const legacyCleanupRef = useRef(false);
  const favouritesTimerRef = useRef<number | null>(null);
  const flushFavouritesRef = useRef<(() => void) | null>(null);

  const repositoryRef = useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => optionsRef.current.callApi(message, options),
      isConnected: () => optionsRef.current.connected,
      canManage: () => optionsRef.current.canConfigure,
    }),
  );

  /**
   * Writes a change expressed against the current favourites. The shared
   * document holds every app's settings under one revision, so another app
   * saving in between is a conflict: the change is then applied once more to
   * what is stored now.
   */
  const saveChange = useCallback(async (change: (current: TvConfig | null) => TvConfig): Promise<TvSaveOutcome> => {
    const repository = repositoryRef.current;
    const { userId: currentUserId } = optionsRef.current;
    savingRef.current = true;
    try {
      const attempt = (current: TvConfig | null, revision: number | null) =>
        repository.saveAppConfiguration(TV_APP_ID, serializeTvConfig(change(current)), revision, currentUserId);
      let result = await attempt(stateRef.current.config, stateRef.current.revision);
      if (result.status === 'conflict') {
        const current = result.current;
        result = await attempt(readConfig(current), current ? current.revision : null);
      }
      if (result.status === 'saved') {
        const next = { status: 'ready' as const, config: readConfig(result.document), revision: result.document.revision };
        stateRef.current = next;
        setState(next);
      }
      return outcomeOf(result);
    } finally {
      savingRef.current = false;
    }
  }, []);

  const load = useCallback(async () => {
    if (savingRef.current) return;
    const result = await repositoryRef.current.load();
    if (savingRef.current) return;
    if (result.status === 'found') {
      const next = { status: 'ready' as const, config: readConfig(result.document), revision: result.document.revision };
      stateRef.current = next;
      setState(next);
      const stored = result.document.apps[TV_APP_ID];
      if (optionsRef.current.canConfigure && hasLegacyTvServiceFields(stored) && !legacyCleanupRef.current) {
        legacyCleanupRef.current = true;
        void saveChange((current) => current ?? { favourites: [] }).then((outcome) => {
          if (outcome === 'saved') return;
          // Tried again on the next visit. Only the outcome is logged, never the entry.
          legacyCleanupRef.current = false;
          console.warn('[CasaUI:tv] the old TV service settings were not removed', outcome);
        });
      }
    } else if (result.status === 'empty') {
      setState({ status: 'ready', config: null, revision: null });
    } else {
      // Favourites read once stay usable.
      setState((current) =>
        current.status === 'ready'
          ? current
          : { status: result.status === 'offline' ? 'offline' : 'unavailable', config: null, revision: null },
      );
    }
  }, [saveChange]);

  useEffect(() => {
    if (!connected) {
      setState((current) => (current.status === 'ready' ? current : { ...current, status: 'offline' }));
      return undefined;
    }
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [connected, callApi, load]);

  const sharedFavourites = state.config?.favourites ?? [];
  const favourites = canConfigure ? pendingFavourites ?? sharedFavourites : deviceFavourites ?? sharedFavourites;

  const setFavourites = useCallback(
    (next: string[]) => {
      if (!optionsRef.current.canConfigure) {
        setDeviceFavourites(next);
        writeDeviceTvFavourites(next);
        return;
      }
      setFavouritesFailed(false);
      setPendingFavourites(next);
      const save = () => {
        favouritesTimerRef.current = null;
        flushFavouritesRef.current = null;
        void saveChange(() => ({ favourites: next })).then((outcome) => {
          // Back to what Home Assistant holds, saved or not.
          setPendingFavourites((pending) => (pending === next ? null : pending));
          if (outcome !== 'saved') {
            setFavouritesFailed(true);
            console.warn('[CasaUI:tv] favourites not saved', outcome);
          }
        });
      };
      // A few quick taps become one write.
      if (favouritesTimerRef.current !== null) window.clearTimeout(favouritesTimerRef.current);
      favouritesTimerRef.current = window.setTimeout(save, FAVOURITES_SAVE_DELAY_MS);
      flushFavouritesRef.current = save;
    },
    [saveChange],
  );

  // Leaving the page does not drop a change still waiting for its write.
  useEffect(
    () => () => {
      if (favouritesTimerRef.current !== null) window.clearTimeout(favouritesTimerRef.current);
      flushFavouritesRef.current?.();
    },
    [],
  );

  return {
    status: state.status,
    favourites,
    favouritesFailed,
    setFavourites,
    reload: load,
  };
}
