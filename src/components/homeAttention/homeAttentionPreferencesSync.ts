import { useEffect, useRef } from 'react';
import {
  createHaAppConfigurationsRepository,
  type HaAppConfigurationsRepository,
} from '../../services/haAppConfigurationsRepository';
import {
  DEFAULT_HOME_ATTENTION_PREFERENCES,
  getHomeAttentionPreferencesRecord,
  normalizeHomeAttentionPreferences,
  normalizeHomeAttentionPreferencesStamp,
  replaceHomeAttentionPreferencesRecord,
  sameHomeAttentionPreferences,
  subscribeHomeAttentionPreferences,
  type HomeAttentionPreferencesRecord,
} from './homeAttentionPreferences';
import type { HomeAttentionSyncOptions } from './homeAttentionSync';

// Where the attention preferences live in Home Assistant, inside Casa UI's
// shared app configuration, next to the shared dismissals. They are one
// household choice: an administrator sets them, every member's Home follows,
// and this browser's copy is only the cache for when Home Assistant is away.
export const HOME_ATTENTION_PREFERENCES_APP_ID = 'home.attention.preferences';
// The stamp of the last value this browser and Home Assistant agreed on. A
// local stamp above it is a choice made here that is not shared yet; anything
// else local is a stale copy, which the shared value replaces.
export const HOME_ATTENTION_PREFERENCES_SYNCED_STORAGE_KEY =
  'ha.dashboard.homeAttention.preferences.synced.v1';
const SAVE_DELAY_MS = 600;
const REFRESH_INTERVAL_MS = 5 * 60_000;

type SharedHomeAttentionPreferences = HomeAttentionPreferencesRecord & {
  updatedByUserId: string;
};

export type HomeAttentionPreferencesLoadDecision = 'use_remote' | 'share_local' | 'keep_local';

export function readSharedHomeAttentionPreferences(
  apps: Record<string, unknown> | undefined,
): HomeAttentionPreferencesRecord | null {
  const stored = apps?.[HOME_ATTENTION_PREFERENCES_APP_ID];
  if (!stored || typeof stored !== 'object') return null;
  const candidate = stored as { preferences?: unknown; updatedAt?: unknown };
  if (!candidate.preferences || typeof candidate.preferences !== 'object') return null;
  return {
    preferences: normalizeHomeAttentionPreferences(candidate.preferences),
    updatedAt: normalizeHomeAttentionPreferencesStamp(candidate.updatedAt),
  };
}

// What a load does with the two copies. Last writer wins, but only a choice
// made on this device and not shared yet can win against Home Assistant:
// comparing stamps alone would let a device whose clock runs ahead overwrite
// newer choices with the stale copy it happens to hold.
export function decideHomeAttentionPreferencesOnLoad({
  local,
  remote,
  syncedAt,
  canWrite,
}: {
  local: HomeAttentionPreferencesRecord;
  remote: HomeAttentionPreferencesRecord | null;
  syncedAt: number;
  canWrite: boolean;
}): HomeAttentionPreferencesLoadDecision {
  if (remote) {
    const unsharedChoice = local.updatedAt > syncedAt && local.updatedAt > remote.updatedAt;
    return canWrite && unsharedChoice ? 'share_local' : 'use_remote';
  }
  // Home Assistant has none yet. An administrator's browser seeds it once with
  // what it had, so choices made before sharing existed are not lost; a copy
  // that is still the defaults has nothing worth sharing.
  const chosenHere =
    local.updatedAt > 0 ||
    !sameHomeAttentionPreferences(local.preferences, DEFAULT_HOME_ATTENTION_PREFERENCES);
  return canWrite && chosenHere ? 'share_local' : 'keep_local';
}

function readSyncedAt() {
  try {
    return normalizeHomeAttentionPreferencesStamp(
      window.localStorage.getItem(HOME_ATTENTION_PREFERENCES_SYNCED_STORAGE_KEY),
    );
  } catch {
    return 0;
  }
}

function writeSyncedAt(stamp: number) {
  try {
    window.localStorage.setItem(HOME_ATTENTION_PREFERENCES_SYNCED_STORAGE_KEY, String(stamp));
  } catch (error) {
    // Without the mark the next load treats a stamped local value as unshared
    // and compares stamps again, which still picks the newer side.
    console.warn('[CasaUI:attention] could not record the preferences sync', error);
  }
}

// Keeps the attention preferences in step with Home Assistant. Mounted once,
// next to the dismissals sync (useVisibleHomeAttention), so the Settings page
// only edits the shared store and never talks to Home Assistant itself.
export function useHomeAttentionPreferencesSync({
  connected,
  callApi,
  canWrite,
  userId,
}: HomeAttentionSyncOptions) {
  const optionsRef = useRef({ connected, callApi, canWrite, userId });
  optionsRef.current = { connected, callApi, canWrite, userId };
  const revisionRef = useRef<number | null>(null);
  const loadedRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const saveAgainRef = useRef(false);
  const repositoryRef = useRef<HaAppConfigurationsRepository | null>(null);
  if (repositoryRef.current === null) {
    repositoryRef.current = createHaAppConfigurationsRepository({
      callApi: (message, options) => {
        const call = optionsRef.current.callApi;
        if (!call) throw new Error('Home Assistant is not available.');
        return call(message, options);
      },
      isConnected: () => optionsRef.current.connected && Boolean(optionsRef.current.callApi),
      canManage: () => optionsRef.current.canWrite,
    });
  }

  useEffect(() => {
    if (!connected || !callApi) {
      loadedRef.current = false;
      return undefined;
    }
    let cancelled = false;
    const repository = repositoryRef.current!;

    // Changes the store without the change counting as a choice to share.
    const applyQuietly = (record: HomeAttentionPreferencesRecord) => {
      applyingRemoteRef.current = true;
      try {
        replaceHomeAttentionPreferencesRecord(record);
      } finally {
        applyingRemoteRef.current = false;
      }
    };

    const applyRemote = (record: HomeAttentionPreferencesRecord) => {
      // Marked first, so another tab that sees the new value through the
      // storage event already knows it is shared and does not send it back.
      writeSyncedAt(record.updatedAt);
      applyQuietly(record);
    };

    const save = async () => {
      if (!optionsRef.current.canWrite) return;
      if (savingRef.current) {
        // A newer choice arrived while the previous one was on its way.
        saveAgainRef.current = true;
        return;
      }
      savingRef.current = true;
      try {
        // Two tries: the second one with the revision a conflict revealed.
        for (let attempt = 0; attempt < 2; attempt += 1) {
          let local = getHomeAttentionPreferencesRecord();
          if (local.updatedAt === 0) {
            // A value saved before sharing existed has no stamp; it gets one
            // as it becomes the household's.
            local = { preferences: local.preferences, updatedAt: Date.now() };
            applyQuietly(local);
          }
          const shared: SharedHomeAttentionPreferences = {
            ...local,
            updatedByUserId: optionsRef.current.userId,
          };
          const result = await repository.saveAppConfiguration(
            HOME_ATTENTION_PREFERENCES_APP_ID,
            shared,
            revisionRef.current,
            optionsRef.current.userId,
          );
          if (result.status === 'saved') {
            revisionRef.current = result.document.revision;
            writeSyncedAt(local.updatedAt);
            return;
          }
          if (result.status !== 'conflict') {
            // Offline, refused or failed: the choice stays here, stamped and
            // unshared, and the next load offers it again.
            console.warn('[CasaUI:attention] shared attention preferences not saved', result.status);
            return;
          }
          // Someone saved the shared document in between (possibly only the
          // dismissals). A later choice on their side wins; otherwise this
          // one is written again on top of their revision.
          revisionRef.current = result.current ? result.current.revision : null;
          const remote = result.current ? readSharedHomeAttentionPreferences(result.current.apps) : null;
          if (remote && remote.updatedAt >= getHomeAttentionPreferencesRecord().updatedAt) {
            applyRemote(remote);
            return;
          }
        }
        console.warn('[CasaUI:attention] shared attention preferences not saved: the document kept changing');
      } catch (error) {
        console.warn('[CasaUI:attention] shared attention preferences not saved', error);
      } finally {
        savingRef.current = false;
        if (saveAgainRef.current) {
          saveAgainRef.current = false;
          void save();
        }
      }
    };

    const load = async () => {
      if (saveTimerRef.current !== null || savingRef.current) return;
      let result: Awaited<ReturnType<HaAppConfigurationsRepository['load']>>;
      try {
        result = await repository.load();
      } catch (error) {
        console.warn('[CasaUI:attention] shared attention preferences not loaded', error);
        return;
      }
      if (cancelled) return;
      let remote: HomeAttentionPreferencesRecord | null;
      if (result.status === 'found') {
        revisionRef.current = result.document.revision;
        remote = readSharedHomeAttentionPreferences(result.document.apps);
      } else if (result.status === 'empty') {
        revisionRef.current = null;
        remote = null;
      } else {
        // Offline or refused: the cached copy keeps working until next time.
        if (result.status === 'error') {
          console.warn('[CasaUI:attention] shared attention preferences not loaded', result.reason);
        }
        return;
      }
      loadedRef.current = true;
      // Read after the await, so a choice made meanwhile is taken into account.
      const decision = decideHomeAttentionPreferencesOnLoad({
        local: getHomeAttentionPreferencesRecord(),
        remote,
        syncedAt: readSyncedAt(),
        canWrite: optionsRef.current.canWrite,
      });
      if (decision === 'use_remote' && remote) applyRemote(remote);
      else if (decision === 'share_local') await save();
    };

    void load();

    const unsubscribe = subscribeHomeAttentionPreferences(() => {
      if (!loadedRef.current || applyingRemoteRef.current || !optionsRef.current.canWrite) return;
      // Nothing new to share, for example another tab already shared it.
      if (getHomeAttentionPreferencesRecord().updatedAt <= readSyncedAt()) return;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void save();
      }, SAVE_DELAY_MS);
    });

    // Picks up what an administrator changed elsewhere: on return to the page
    // and now and then.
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
    // canWrite is a dependency so that an administrator whose identity arrives
    // after the connection shares a pending choice right away, not at the
    // next refresh.
  }, [callApi, canWrite, connected]);
}
