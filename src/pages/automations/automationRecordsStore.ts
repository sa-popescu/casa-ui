import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type HaAppConfigurationsRepository,
} from '../../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { STORAGE_KEY, normalizeSavedRecord, readSavedAutomations } from './utils';

/**
 * The automations builder's records (the sentence behind each automation it
 * wrote) live in Home Assistant, in Casa UI's shared app configuration, so an
 * automation made on the phone can be edited from the tablet. This browser's
 * copy under STORAGE_KEY is only the cache for when Home Assistant is away.
 *
 * Records merge one by one, the newer `updatedAt` winning, and a deletion is
 * kept as a dated tombstone so a device holding an old copy cannot bring it
 * back. Writing needs a Home Assistant administrator; everyone else reads.
 */

export const AUTOMATIONS_BUILDER_APP_ID = 'automations.builder';
// Whether this browser's records were merged into the shared list, whether it
// has changes Home Assistant has not got yet, and the deletions made here.
export const AUTOMATIONS_SYNC_STORAGE_KEY = 'ha.dashboard.automations.builder.sync.v1';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60_000;
const SAVE_ATTEMPTS = 3;
const REFRESH_INTERVAL_MS = 5 * 60_000;

// What Home Assistant reports about the linked automation right now. It is
// read from the live states on every render and never shared.
const LIVE_FIELDS = ['linkedHaState', 'linkedHaLastTriggered', 'missingInHaSince'] as const;

export type AutomationRecord = {
  id: string;
  updatedAt: number;
  haConfigId?: string | null;
  [field: string]: unknown;
};

export type AutomationRecordSet = {
  records: AutomationRecord[];
  // record id -> when it was deleted
  deleted: Record<string, number>;
};

type SharedAutomationRecords = AutomationRecordSet & {
  updatedAt: number;
  updatedByUserId: string;
};

type SyncMarks = {
  migrated: boolean;
  dirty: boolean;
  deleted: Record<string, number>;
};

export type AutomationsSyncState =
  // Working from this device's copy: not connected, or not loaded yet.
  | 'local'
  // In step with Home Assistant.
  | 'shared'
  | 'saving'
  // Loaded from Home Assistant; this user cannot change it.
  | 'readOnly'
  // Changes made here that Home Assistant has not got yet; they are retried.
  | 'pending'
  // This connection cannot store the shared configuration at all.
  | 'unsupported';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeRecord(value: unknown): AutomationRecord | null {
  const record = normalizeSavedRecord(value) as AutomationRecord | null;
  return record && typeof record.id === 'string' ? record : null;
}

function normalizeDeleted(value: unknown, now: number): Record<string, number> {
  if (!isRecord(value)) return {};
  const deleted: Record<string, number> = {};
  Object.entries(value).forEach(([id, at]) => {
    if (typeof at === 'number' && Number.isFinite(at) && now - at <= TOMBSTONE_TTL_MS) deleted[id] = at;
  });
  return deleted;
}

export function toSharedRecord(record: AutomationRecord): AutomationRecord {
  const shared: AutomationRecord = { ...record };
  LIVE_FIELDS.forEach((field) => {
    delete shared[field];
  });
  return shared;
}

export function readSharedAutomationRecords(
  apps: Record<string, unknown> | undefined,
  now = Date.now(),
): AutomationRecordSet | null {
  const stored = apps?.[AUTOMATIONS_BUILDER_APP_ID];
  if (!isRecord(stored) || !Array.isArray(stored.records)) return null;
  return {
    records: stored.records
      .map((entry) => normalizeRecord(entry))
      .filter((entry): entry is AutomationRecord => entry !== null),
    deleted: normalizeDeleted(stored.deleted, now),
  };
}

/**
 * One list out of two. Commutative, so it does not matter which side is "ours":
 * the newer copy of each record wins, a tombstone newer than a record removes
 * it, and two records for the same Home Assistant automation become one.
 */
export function mergeAutomationRecordSets(
  first: AutomationRecordSet,
  second: AutomationRecordSet,
  now = Date.now(),
): AutomationRecordSet {
  const deleted: Record<string, number> = {};
  [first.deleted, second.deleted].forEach((tombstones) => {
    Object.entries(tombstones).forEach(([id, at]) => {
      if (now - at > TOMBSTONE_TTL_MS) return;
      deleted[id] = Math.max(deleted[id] ?? 0, at);
    });
  });

  const newer = (a: AutomationRecord, b: AutomationRecord) =>
    a.updatedAt !== b.updatedAt ? (a.updatedAt > b.updatedAt ? a : b) : a.id <= b.id ? a : b;

  const byId = new Map<string, AutomationRecord>();
  [...first.records, ...second.records].forEach((record) => {
    const existing = byId.get(record.id);
    byId.set(record.id, existing ? newer(existing, record) : record);
  });

  const byConfigId = new Map<string, AutomationRecord>();
  const withoutConfigId: AutomationRecord[] = [];
  byId.forEach((record) => {
    if (deleted[record.id] !== undefined && deleted[record.id] >= record.updatedAt) return;
    const configId = typeof record.haConfigId === 'string' ? record.haConfigId : '';
    if (!configId) {
      withoutConfigId.push(record);
      return;
    }
    const existing = byConfigId.get(configId);
    byConfigId.set(configId, existing ? newer(existing, record) : record);
  });

  const records = [...byConfigId.values(), ...withoutConfigId].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id),
  );
  return { records, deleted };
}

export function sameAutomationRecordSet(first: AutomationRecordSet | null, second: AutomationRecordSet | null) {
  if (!first || !second) return first === second;
  const canonical = (set: AutomationRecordSet) =>
    JSON.stringify({
      records: [...set.records].map(toSharedRecord).sort((a, b) => a.id.localeCompare(b.id)),
      deleted: Object.entries(set.deleted).sort(([a], [b]) => a.localeCompare(b)),
    });
  return canonical(first) === canonical(second);
}

function readSyncMarks(): SyncMarks {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(AUTOMATIONS_SYNC_STORAGE_KEY) ?? 'null');
    if (isRecord(parsed)) {
      return {
        migrated: parsed.migrated === true,
        dirty: parsed.dirty === true,
        deleted: normalizeDeleted(parsed.deleted, Date.now()),
      };
    }
  } catch {
    // An unreadable mark is treated as a browser that never shared anything,
    // which only means its records are offered to the merge once more.
  }
  return { migrated: false, dirty: false, deleted: {} };
}

function writeSyncMarks(marks: SyncMarks) {
  try {
    window.localStorage.setItem(AUTOMATIONS_SYNC_STORAGE_KEY, JSON.stringify(marks));
  } catch (error) {
    console.warn('[CasaUI:automations] could not record the builder sync state', error);
  }
}

function writeCache(records: AutomationRecord[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records.map(toSharedRecord)));
  } catch (error) {
    console.warn('[CasaUI:automations] could not cache the builder records', error);
  }
}

export type AutomationRecordsStoreOptions = {
  connected: boolean;
  callApi?: DashboardHaApiCaller | null;
  canWrite: boolean;
  userId: string;
};

export function useAutomationRecordsStore({ connected, callApi, canWrite, userId }: AutomationRecordsStoreOptions) {
  const [records, setRecords] = useState<AutomationRecord[]>(
    () => readSavedAutomations() as AutomationRecord[],
  );
  const [syncState, setSyncState] = useState<AutomationsSyncState>('local');
  const recordsRef = useRef(records);
  const optionsRef = useRef({ connected, callApi, canWrite, userId });
  optionsRef.current = { connected, callApi, canWrite, userId };
  const revisionRef = useRef<number | null>(null);
  const remoteRef = useRef<AutomationRecordSet | null>(null);
  // Bumped on every change made here, so a save that raced a newer change
  // knows it did not carry it.
  const versionRef = useRef(0);
  const savingRef = useRef(false);
  const saveAgainRef = useRef(false);
  const mountedRef = useRef(true);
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

  const report = useCallback((state: AutomationsSyncState) => {
    if (mountedRef.current) setSyncState(state);
  }, []);

  const applyRecords = useCallback((next: AutomationRecord[]) => {
    recordsRef.current = next;
    writeCache(next);
    if (mountedRef.current) setRecords(next);
  }, []);

  const localSet = useCallback((): AutomationRecordSet => ({
    records: recordsRef.current.map(toSharedRecord),
    deleted: readSyncMarks().deleted,
  }), []);

  const save = useCallback(async (): Promise<void> => {
    if (!optionsRef.current.canWrite) {
      report(readSyncMarks().dirty ? 'pending' : 'readOnly');
      return;
    }
    if (savingRef.current) {
      saveAgainRef.current = true;
      return;
    }
    savingRef.current = true;
    report('saving');
    try {
      for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
        const version = versionRef.current;
        const remote = remoteRef.current;
        const merged = remote ? mergeAutomationRecordSets(localSet(), remote) : mergeAutomationRecordSets(localSet(), { records: [], deleted: {} });
        const shared: SharedAutomationRecords = {
          ...merged,
          updatedAt: Date.now(),
          updatedByUserId: optionsRef.current.userId,
        };
        const result = await repositoryRef.current!.saveAppConfiguration(
          AUTOMATIONS_BUILDER_APP_ID,
          shared,
          revisionRef.current,
          optionsRef.current.userId,
        );
        if (result.status === 'saved') {
          revisionRef.current = result.document.revision;
          remoteRef.current = merged;
          if (versionRef.current === version) {
            writeSyncMarks({ migrated: true, dirty: false, deleted: merged.deleted });
            applyRecords(merged.records);
            report('shared');
          } else {
            // Something changed while this was on its way: send that too.
            saveAgainRef.current = true;
          }
          return;
        }
        if (result.status === 'conflict') {
          // Someone saved the shared document in between; merge with theirs.
          revisionRef.current = result.current ? result.current.revision : null;
          remoteRef.current = result.current ? readSharedAutomationRecords(result.current.apps) : null;
          continue;
        }
        console.warn('[CasaUI:automations] builder records not shared', result.status);
        report(result.status === 'unsupported' ? 'unsupported' : result.status === 'unauthorized' ? 'readOnly' : 'pending');
        return;
      }
      console.warn('[CasaUI:automations] builder records not shared: the document kept changing');
      report('pending');
    } catch (error) {
      console.warn('[CasaUI:automations] builder records not shared', error);
      report('pending');
    } finally {
      savingRef.current = false;
      if (saveAgainRef.current && mountedRef.current) {
        saveAgainRef.current = false;
        void save();
      }
    }
  }, [applyRecords, localSet, report]);

  const load = useCallback(async (): Promise<void> => {
    if (savingRef.current) return;
    let result: Awaited<ReturnType<HaAppConfigurationsRepository['load']>>;
    try {
      result = await repositoryRef.current!.load();
    } catch (error) {
      console.warn('[CasaUI:automations] builder records not loaded', error);
      report(readSyncMarks().dirty ? 'pending' : 'local');
      return;
    }
    if (!mountedRef.current || savingRef.current) return;
    let remote: AutomationRecordSet | null;
    if (result.status === 'found') {
      revisionRef.current = result.document.revision;
      remote = readSharedAutomationRecords(result.document.apps);
    } else if (result.status === 'empty') {
      revisionRef.current = null;
      remote = null;
    } else {
      if (result.status === 'error') console.warn('[CasaUI:automations] builder records not loaded', result.reason);
      report(result.status === 'unsupported' ? 'unsupported' : readSyncMarks().dirty ? 'pending' : 'local');
      return;
    }
    remoteRef.current = remote;

    const marks = readSyncMarks();
    const local = localSet();
    // What only this browser knows: changes not shared yet, the list it kept
    // before sharing existed, or a list Home Assistant has lost.
    const localContribution =
      marks.dirty || (!marks.migrated && local.records.length > 0) || (!remote && local.records.length > 0);
    if (localContribution) {
      if (optionsRef.current.canWrite) {
        await save();
        return;
      }
      // Kept here for an administrator to share later, shown with the rest.
      applyRecords(remote ? mergeAutomationRecordSets(local, remote).records : local.records);
      report(remote ? 'readOnly' : 'local');
      return;
    }
    if (remote) {
      writeSyncMarks({ migrated: true, dirty: false, deleted: remote.deleted });
      if (!sameAutomationRecordSet(local, remote)) applyRecords(remote.records);
    }
    report(optionsRef.current.canWrite ? 'shared' : 'readOnly');
  }, [applyRecords, localSet, report, save]);

  /**
   * Changes the list here and shares it. The updater gets the current records;
   * whatever it drops is remembered as deleted.
   */
  const updateRecords = useCallback((updater: (current: AutomationRecord[]) => AutomationRecord[]) => {
    const current = recordsRef.current;
    const next = updater(current);
    if (next === current) return;
    const now = Date.now();
    const marks = readSyncMarks();
    const kept = new Set(next.map((record) => record.id));
    current.forEach((record) => {
      if (!kept.has(record.id)) marks.deleted[record.id] = now;
    });
    writeSyncMarks({ ...marks, dirty: true });
    versionRef.current += 1;
    applyRecords(next);
    if (optionsRef.current.connected && optionsRef.current.callApi) void save();
    else report('pending');
  }, [applyRecords, report, save]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!connected || !callApi) {
      report(readSyncMarks().dirty ? 'pending' : 'local');
      return undefined;
    }
    void load();
    // Picks up what was changed on another device: on return to the page and
    // now and then while it stays open.
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
    };
    // canWrite is a dependency so an administrator whose identity arrives after
    // the connection shares pending changes right away.
  }, [callApi, canWrite, connected, load, report]);

  return {
    records,
    syncState,
    updateRecords,
    retry: load,
  };
}
