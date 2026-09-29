import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type AppConfigurationSaveResult,
  type SharedAppConfigurationsDocument,
} from '../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { parseTvConfig, serializeTvConfig, TV_APP_ID, type TvConfig } from './tvModel';
import { readDeviceTvFavourites, writeDeviceTvFavourites } from './tvStorage';

/**
 * The TV settings (service address, token, favourites), kept in Casa UI's
 * shared app configuration in Home Assistant under 'tv.digitv'. Everyone in the
 * household reads them; only a Home Assistant administrator can write, so the
 * others keep their favourites on their own device.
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
  const favouritesTimerRef = useRef<number | null>(null);
  const flushFavouritesRef = useRef<(() => void) | null>(null);

  const repositoryRef = useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => optionsRef.current.callApi(message, options),
      isConnected: () => optionsRef.current.connected,
      canManage: () => optionsRef.current.canConfigure,
    }),
  );

  const load = useCallback(async () => {
    if (savingRef.current) return;
    const result = await repositoryRef.current.load();
    if (savingRef.current) return;
    if (result.status === 'found') {
      setState({ status: 'ready', config: readConfig(result.document), revision: result.document.revision });
    } else if (result.status === 'empty') {
      setState({ status: 'ready', config: null, revision: null });
    } else {
      // Settings read once stay usable: the TV service does not need Home Assistant.
      setState((current) =>
        current.status === 'ready'
          ? current
          : { status: result.status === 'offline' ? 'offline' : 'unavailable', config: null, revision: null },
      );
    }
  }, []);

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

  /**
   * Writes a change expressed against the current settings. The shared
   * document holds every app's settings under one revision, so another app
   * saving in between is a conflict: the change is then applied once more to
   * what is stored now.
   */
  const saveChange = useCallback(
    async (change: (current: TvConfig | null) => TvConfig | null): Promise<TvSaveOutcome> => {
      const repository = repositoryRef.current;
      const { userId: currentUserId } = optionsRef.current;
      savingRef.current = true;
      try {
        const attempt = async (current: TvConfig | null, revision: number | null) => {
          const next = change(current);
          if (!next) return null;
          return repository.saveAppConfiguration(TV_APP_ID, serializeTvConfig(next), revision, currentUserId);
        };
        let result = await attempt(stateRef.current.config, stateRef.current.revision);
        if (result?.status === 'conflict') {
          const current = result.current;
          result = await attempt(readConfig(current), current ? current.revision : null);
        }
        if (!result) return 'error';
        if (result.status === 'saved') {
          setState({ status: 'ready', config: readConfig(result.document), revision: result.document.revision });
        }
        return outcomeOf(result);
      } finally {
        savingRef.current = false;
      }
    },
    [],
  );

  // From the setup sheet. Without a new token the saved one is kept.
  const saveService = useCallback(
    (baseUrl: string, token: string | null) =>
      saveChange((current) => {
        const nextToken = token ?? current?.token;
        if (!nextToken) return null;
        return { baseUrl, token: nextToken, favourites: current?.favourites ?? [] };
      }),
    [saveChange],
  );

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
        void saveChange((current) => (current ? { ...current, favourites: next } : null)).then((outcome) => {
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
    config: state.config,
    favourites,
    favouritesFailed,
    setFavourites,
    saveService,
    reload: load,
  };
}
