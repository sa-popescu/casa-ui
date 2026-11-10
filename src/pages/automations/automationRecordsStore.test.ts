import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_CONFIGURATIONS_SCHEMA,
  APP_CONFIGURATIONS_VERSION,
  type SharedAppConfigurationsDocument,
} from '../../services/haAppConfigurationsRepository';
import {
  AUTOMATIONS_BUILDER_APP_ID,
  AUTOMATIONS_SYNC_STORAGE_KEY,
  mergeAutomationRecordSets,
  readSharedAutomationRecords,
  sameAutomationRecordSet,
  toSharedRecord,
  useAutomationRecordsStore,
  type AutomationRecord,
} from './automationRecordsStore';
import { STORAGE_KEY } from './records/savedRecords';
import { createFakeSharedDocumentServer } from '../../services/haSharedDocuments.fixture';

function record(id: string, updatedAt: number, extra: Partial<AutomationRecord> = {}): AutomationRecord {
  return {
    id,
    name: id,
    event: { id: 'e', label: 'Motion', triggerType: 'state' },
    action: { id: 'a', label: 'Light on', serviceDomain: 'light', serviceName: 'turn_on' },
    conditions: [],
    updatedAt,
    createdAt: updatedAt,
    haConfigId: `${id}_cfg`,
    ...extra,
  };
}

function sharedDocument(apps: Record<string, unknown>, revision = 1): SharedAppConfigurationsDocument {
  return {
    schema: APP_CONFIGURATIONS_SCHEMA,
    version: APP_CONFIGURATIONS_VERSION,
    revision,
    updatedAt: new Date().toISOString(),
    updatedByUserId: 'someone',
    apps,
  };
}

// The Casa UI integration's shared app configurations, kept in memory.
// Setting state.document is another device saving.
function fakeHomeAssistant(initial: SharedAppConfigurationsDocument | null = null) {
  const server = createFakeSharedDocumentServer({ app_configurations: initial });
  const state = {
    get document() {
      return server.value('app_configurations') as SharedAppConfigurationsDocument | null;
    },
    set document(value: SharedAppConfigurationsDocument | null) {
      server.put('app_configurations', value);
    },
  };
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    const answer = server.handle(message);
    if (answer !== null) return answer;
    throw new Error('unknown command');
  });
  const writes = () => callApi.mock.calls.filter(([message]) => message.type === 'casaui/config/set').length;
  const shared = () =>
    state.document?.apps[AUTOMATIONS_BUILDER_APP_ID] as
      | { records: AutomationRecord[]; deleted: Record<string, number>; updatedByUserId: string }
      | undefined;
  return { state, callApi, writes, shared };
}

function mountStore(ha: ReturnType<typeof fakeHomeAssistant>, canWrite: boolean) {
  return renderHook(() =>
    useAutomationRecordsStore({
      connected: true,
      callApi: ha.callApi,
      canWrite,
      userId: canWrite ? 'admin-id' : 'member-id',
    }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('merging builder records', () => {
  it('keeps the newer copy of each record, whichever side it comes from', () => {
    const merged = mergeAutomationRecordSets(
      { records: [record('a', 10, { name: 'old' }), record('b', 5)], deleted: {} },
      { records: [record('a', 20, { name: 'new' }), record('c', 7)], deleted: {} },
      100,
    );
    expect(merged.records.map((entry) => [entry.id, entry.name])).toEqual([
      ['a', 'new'],
      ['c', 'c'],
      ['b', 'b'],
    ]);
    const reversed = mergeAutomationRecordSets(
      { records: [record('a', 20, { name: 'new' }), record('c', 7)], deleted: {} },
      { records: [record('a', 10, { name: 'old' }), record('b', 5)], deleted: {} },
      100,
    );
    expect(sameAutomationRecordSet(merged, reversed)).toBe(true);
  });

  it('does not let an old copy bring back a deleted record, but a later edit survives', () => {
    const merged = mergeAutomationRecordSets(
      { records: [record('a', 10), record('b', 30)], deleted: {} },
      { records: [], deleted: { a: 20, b: 20 } },
      100,
    );
    expect(merged.records.map((entry) => entry.id)).toEqual(['b']);
    expect(merged.deleted).toEqual({ a: 20, b: 20 });
  });

  it('forgets tombstones after ninety days', () => {
    const day = 24 * 60 * 60_000;
    const merged = mergeAutomationRecordSets({ records: [], deleted: { a: 0 } }, { records: [], deleted: {} }, 91 * day);
    expect(merged.deleted).toEqual({});
  });

  it('keeps one record per Home Assistant automation', () => {
    const merged = mergeAutomationRecordSets(
      { records: [record('a', 10, { haConfigId: 'same' })], deleted: {} },
      { records: [record('b', 20, { haConfigId: 'same' })], deleted: {} },
      100,
    );
    expect(merged.records.map((entry) => entry.id)).toEqual(['b']);
  });

  it('shares definitions only, never what Home Assistant reports live', () => {
    const shared = toSharedRecord(record('a', 1, { linkedHaState: 'on', linkedHaLastTriggered: 5, missingInHaSince: 3 }));
    expect(shared).not.toHaveProperty('linkedHaState');
    expect(shared).not.toHaveProperty('linkedHaLastTriggered');
    expect(shared).not.toHaveProperty('missingInHaSince');
    expect(shared.haConfigId).toBe('a_cfg');
  });

  it('reads the shared entry and drops what is not a record', () => {
    const set = readSharedAutomationRecords(
      { [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 1), { id: 'broken' }], deleted: { x: 5 } } },
      10,
    );
    expect(set?.records.map((entry) => entry.id)).toEqual(['a']);
    expect(set?.deleted).toEqual({ x: 5 });
    expect(readSharedAutomationRecords({})).toBeNull();
  });
});

describe('useAutomationRecordsStore', () => {
  it('moves what this browser held into Home Assistant once, merged with what is there', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([record('mine', 50)]));
    const ha = fakeHomeAssistant(
      sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('theirs', 40)], deleted: {} } }),
    );
    const { result } = mountStore(ha, true);

    await waitFor(() => expect(result.current.syncState).toBe('shared'));
    expect(ha.shared()?.records.map((entry) => entry.id).sort()).toEqual(['mine', 'theirs']);
    expect(ha.shared()?.updatedByUserId).toBe('admin-id');
    expect(result.current.records.map((entry) => entry.id).sort()).toEqual(['mine', 'theirs']);
    expect(JSON.parse(window.localStorage.getItem(AUTOMATIONS_SYNC_STORAGE_KEY)!)).toMatchObject({
      migrated: true,
      dirty: false,
    });
    expect(ha.writes()).toBe(1);

    // Once shared, the list in Home Assistant is the truth: loading again
    // writes nothing.
    cleanup();
    const again = mountStore(ha, true);
    await waitFor(() => expect(again.result.current.syncState).toBe('shared'));
    expect(ha.writes()).toBe(1);
  });

  it('takes the shared list when this browser has nothing of its own', async () => {
    const ha = fakeHomeAssistant(
      sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('theirs', 40)], deleted: {} } }),
    );
    const { result } = mountStore(ha, true);
    await waitFor(() => expect(result.current.records.map((entry) => entry.id)).toEqual(['theirs']));
    expect(ha.writes()).toBe(0);
    // Cached for when Home Assistant is away.
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)[0].id).toBe('theirs');
  });

  it('shares a change and remembers a deletion', async () => {
    const ha = fakeHomeAssistant(
      sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 10), record('b', 20)], deleted: {} } }),
    );
    const { result } = mountStore(ha, true);
    await waitFor(() => expect(result.current.records).toHaveLength(2));

    act(() => result.current.updateRecords((current) => current.filter((entry) => entry.id !== 'a')));
    await waitFor(() => expect(ha.shared()?.records.map((entry) => entry.id)).toEqual(['b']));
    expect(ha.shared()?.deleted.a).toBeGreaterThan(0);
    await waitFor(() => expect(result.current.syncState).toBe('shared'));
  });

  it('merges with a change another device saved in between', async () => {
    const ha = fakeHomeAssistant(
      sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 10)], deleted: {} } }),
    );
    const { result } = mountStore(ha, true);
    await waitFor(() => expect(result.current.syncState).toBe('shared'));

    // The tablet adds one while the phone still holds revision 1.
    ha.state.document = sharedDocument(
      { [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 10), record('tablet', 30)], deleted: {} } },
      2,
    );
    act(() => result.current.updateRecords((current) => [record('phone', 40), ...current]));

    await waitFor(() => expect(result.current.syncState).toBe('shared'));
    expect(ha.shared()?.records.map((entry) => entry.id).sort()).toEqual(['a', 'phone', 'tablet']);
    expect(result.current.records.map((entry) => entry.id).sort()).toEqual(['a', 'phone', 'tablet']);
  });

  it('merges with a change that reached the Casa UI integration between its read and its write', async () => {
    const server = createFakeSharedDocumentServer({
      app_configurations: sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 10)], deleted: {} } }),
    });
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      const answer = server.handle(message);
      if (answer !== null) return answer;
      throw new Error(`the integration path must not use ${String(message.type)}`);
    });
    const { result } = renderHook(() =>
      useAutomationRecordsStore({ connected: true, callApi, canWrite: true, userId: 'admin-id' }),
    );
    await waitFor(() => expect(result.current.syncState).toBe('shared'));

    // The tablet's save lands after the phone read revision 1 and before it writes.
    server.beforeNextWrite(
      () => server.put(
        'app_configurations',
        sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('a', 10), record('tablet', 30)], deleted: {} } }, 2),
      ),
      'app_configurations',
    );
    act(() => result.current.updateRecords((current) => [record('phone', 40), ...current]));

    await waitFor(() => expect(server.state.writes).toBe(1));
    await waitFor(() => expect(result.current.syncState).toBe('shared'));
    const stored = readSharedAutomationRecords(
      (server.value('app_configurations') as SharedAppConfigurationsDocument).apps,
    );
    expect(stored?.records.map((entry) => entry.id).sort()).toEqual(['a', 'phone', 'tablet']);
    expect(server.state.conflicts).toBe(1);
    expect(result.current.records.map((entry) => entry.id).sort()).toEqual(['a', 'phone', 'tablet']);
  });

  it('gives a member the shared list to read and keeps their browser’s records for an administrator', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([record('legacy', 5)]));
    const ha = fakeHomeAssistant(
      sharedDocument({ [AUTOMATIONS_BUILDER_APP_ID]: { records: [record('theirs', 40)], deleted: {} } }),
    );
    const { result } = mountStore(ha, false);

    await waitFor(() => expect(result.current.syncState).toBe('readOnly'));
    expect(result.current.records.map((entry) => entry.id).sort()).toEqual(['legacy', 'theirs']);
    expect(ha.writes()).toBe(0);
    expect(JSON.parse(window.localStorage.getItem(AUTOMATIONS_SYNC_STORAGE_KEY) ?? '{}').migrated).not.toBe(true);
  });

  it('keeps a change pending when Home Assistant cannot store it', async () => {
    const ha = fakeHomeAssistant(null);
    ha.callApi.mockImplementation(async (message: Record<string, unknown>) => {
      // The integration reads, but cannot store the change.
      if (message.type === 'casaui/config/get') {
        return { document: 'app_configurations', value: null, revision: 0, updated_at: null, fingerprint: null };
      }
      throw new Error('Server error');
    });
    const { result } = mountStore(ha, true);
    await waitFor(() => expect(result.current.syncState).toBe('shared'));

    act(() => result.current.updateRecords((current) => [record('new', 10), ...current]));
    await waitFor(() => expect(result.current.syncState).toBe('pending'));
    expect(result.current.records.map((entry) => entry.id)).toEqual(['new']);
    expect(JSON.parse(window.localStorage.getItem(AUTOMATIONS_SYNC_STORAGE_KEY)!).dirty).toBe(true);
  });
});
