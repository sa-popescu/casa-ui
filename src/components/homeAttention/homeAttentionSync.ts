import { useEffect, useRef } from 'react';
import { createHaAppConfigurationsRepository } from '../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import {
  getHomeAttentionSuppressionsSnapshot,
  normalizeHomeAttentionSuppressions,
  setHomeAttentionSuppressions,
  subscribeHomeAttentionSuppressions,
  type HomeAttentionSuppression,
} from './homeAttentionSuppressions';

// Where ignored and snoozed alerts live in Home Assistant, inside Casa UI's
// shared app configuration, so a choice made on the phone holds on the tablet.
export const HOME_ATTENTION_DISMISSALS_APP_ID = 'home.attention.dismissals';
// Set once this device has merged its own list into the shared one; from then
// on the shared list is the truth and a stale local copy cannot resurrect an
// alert someone turned back on elsewhere.
const SYNCED_STORAGE_KEY = 'ha.dashboard.homeAttention.synced.v1';
const SAVE_DELAY_MS = 600;
const REFRESH_INTERVAL_MS = 5 * 60_000;

export type HomeAttentionSyncOptions = {
  connected: boolean;
  callApi?: DashboardHaApiCaller | null;
  // Writing the shared document needs a Home Assistant administrator; others
  // keep their choices on this device only.
  canWrite: boolean;
  userId: string;
};

function readRemote(apps: Record<string, unknown> | undefined): HomeAttentionSuppression[] {
  const stored = apps?.[HOME_ATTENTION_DISMISSALS_APP_ID];
  const list = stored && typeof stored === 'object' ? (stored as { suppressions?: unknown }).suppressions : undefined;
  return normalizeHomeAttentionSuppressions(list);
}

function sameList(first: HomeAttentionSuppression[], second: HomeAttentionSuppression[]) {
  return JSON.stringify(first) === JSON.stringify(second);
}

function readSyncedFlag() {
  try {
    return window.localStorage.getItem(SYNCED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSyncedFlag() {
  try {
    window.localStorage.setItem(SYNCED_STORAGE_KEY, '1');
  } catch {
    // Without the flag the next load merges again, which only re-adds entries.
  }
}

export function useHomeAttentionSync({ connected, callApi, canWrite, userId }: HomeAttentionSyncOptions) {
  const optionsRef = useRef({ connected, callApi, canWrite, userId });
  optionsRef.current = { connected, callApi, canWrite, userId };
  const revisionRef = useRef<number | null>(null);
  const loadedRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const savingRef = useRef(false);

  const repositoryRef = useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => {
        const call = optionsRef.current.callApi;
        if (!call) throw new Error('Home Assistant is not available.');
        return call(message, options);
      },
      isConnected: () => optionsRef.current.connected && Boolean(optionsRef.current.callApi),
      canManage: () => optionsRef.current.canWrite,
    }),
  );

  useEffect(() => {
    if (!connected || !callApi) {
      loadedRef.current = false;
      return undefined;
    }
    let cancelled = false;
    const repository = repositoryRef.current;

    const applyRemote = (list: HomeAttentionSuppression[]) => {
      if (sameList(list, getHomeAttentionSuppressionsSnapshot())) return;
      applyingRemoteRef.current = true;
      setHomeAttentionSuppressions(list);
      applyingRemoteRef.current = false;
    };

    const save = async () => {
      if (!optionsRef.current.canWrite || savingRef.current) return;
      savingRef.current = true;
      try {
        const local = getHomeAttentionSuppressionsSnapshot();
        const result = await repository.saveAppConfiguration(
          HOME_ATTENTION_DISMISSALS_APP_ID,
          { suppressions: local },
          revisionRef.current,
          optionsRef.current.userId,
        );
        if (result.status === 'saved') {
          revisionRef.current = result.document.revision;
          return;
        }
        if (result.status === 'conflict') {
          // Someone saved in between: keep both sides, then write the union.
          const merged = normalizeHomeAttentionSuppressions([
            ...(result.current ? readRemote(result.current.apps) : []),
            ...getHomeAttentionSuppressionsSnapshot(),
          ]);
          applyRemote(merged);
          const retry = await repository.saveAppConfiguration(
            HOME_ATTENTION_DISMISSALS_APP_ID,
            { suppressions: merged },
            result.current ? result.current.revision : null,
            optionsRef.current.userId,
          );
          if (retry.status === 'saved') revisionRef.current = retry.document.revision;
          else console.warn('[CasaUI:attention] shared dismissals not saved', retry.status);
          return;
        }
        console.warn('[CasaUI:attention] shared dismissals not saved', result.status);
      } finally {
        savingRef.current = false;
      }
    };

    const load = async () => {
      if (saveTimerRef.current !== null || savingRef.current) return;
      const result = await repository.load();
      if (cancelled) return;
      let remote: HomeAttentionSuppression[];
      if (result.status === 'found') {
        remote = readRemote(result.document.apps);
        revisionRef.current = result.document.revision;
      } else if (result.status === 'empty') {
        remote = [];
        revisionRef.current = null;
      } else {
        return;
      }
      const synced = readSyncedFlag();
      // A member cannot write the shared list, so what they ignored lives only
      // on their device: keep it next to the household's list instead of
      // letting the next refresh wipe it.
      const next = synced && optionsRef.current.canWrite
        ? remote
        : normalizeHomeAttentionSuppressions([...remote, ...getHomeAttentionSuppressionsSnapshot()]);
      applyRemote(next);
      loadedRef.current = true;
      if (!synced) {
        if (!sameList(next, remote)) await save();
        writeSyncedFlag();
      }
    };

    void load();

    const unsubscribe = subscribeHomeAttentionSuppressions(() => {
      if (!loadedRef.current || applyingRemoteRef.current) return;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void save();
      }, SAVE_DELAY_MS);
    });

    // Picks up what another device changed: on return to the page and now and then.
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void save();
      }
    };
  }, [callApi, connected]);
}
