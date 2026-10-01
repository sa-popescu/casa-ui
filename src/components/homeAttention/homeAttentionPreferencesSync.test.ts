import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_CONFIGURATIONS_SCHEMA,
  APP_CONFIGURATIONS_VERSION,
  type SharedAppConfigurationsDocument,
} from '../../services/haAppConfigurationsRepository';
import { createFakeSharedDocumentServer } from '../../services/haSharedDocuments.fixture';
import {
  DEFAULT_HOME_ATTENTION_PREFERENCES,
  HOME_ATTENTION_STORAGE_KEY,
  getHomeAttentionPreferencesRecord,
  getHomeAttentionPreferencesSnapshot,
  reloadHomeAttentionPreferences,
  setHomeAttentionPreferences,
  type HomeAttentionPreferences,
} from './homeAttentionPreferences';
import {
  HOME_ATTENTION_PREFERENCES_APP_ID,
  HOME_ATTENTION_PREFERENCES_SYNCED_STORAGE_KEY,
  decideHomeAttentionPreferencesOnLoad,
  useHomeAttentionPreferencesSync,
} from './homeAttentionPreferencesSync';

const customized: HomeAttentionPreferences = {
  ...DEFAULT_HOME_ATTENTION_PREFERENCES,
  enabled: false,
  batteryWarningThreshold: 30,
};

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
  const reads = () => callApi.mock.calls.filter(([message]) => message.type === 'casaui/config/get').length;
  const shared = () => state.document?.apps[HOME_ATTENTION_PREFERENCES_APP_ID] as
    | { preferences: HomeAttentionPreferences; updatedAt: number; updatedByUserId: string }
    | undefined;
  return { state, callApi, writes, reads, shared };
}

function storeLegacyPreferences(preferences: HomeAttentionPreferences) {
  // What an older Casa UI saved: the preferences alone, without a stamp.
  window.localStorage.setItem(HOME_ATTENTION_STORAGE_KEY, JSON.stringify(preferences));
  reloadHomeAttentionPreferences();
}

function mountSync(ha: ReturnType<typeof fakeHomeAssistant>, canWrite: boolean) {
  return renderHook(() =>
    useHomeAttentionPreferencesSync({
      connected: true,
      callApi: ha.callApi,
      canWrite,
      userId: canWrite ? 'admin-id' : 'member-id',
    }),
  );
}

const waitMoreThanTheSaveDelay = () => act(() => new Promise((resolve) => setTimeout(resolve, 800)));

beforeEach(() => {
  window.localStorage.clear();
  reloadHomeAttentionPreferences();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('decideHomeAttentionPreferencesOnLoad', () => {
  const remote = { preferences: customized, updatedAt: 2_000 };

  it('lets only an unshared choice made here beat Home Assistant', () => {
    const edited = { preferences: DEFAULT_HOME_ATTENTION_PREFERENCES, updatedAt: 3_000 };
    expect(decideHomeAttentionPreferencesOnLoad({ local: edited, remote, syncedAt: 1_000, canWrite: true }))
      .toBe('share_local');
    // Already shared at 3000: a newer stamp alone is a clock running ahead.
    expect(decideHomeAttentionPreferencesOnLoad({ local: edited, remote, syncedAt: 3_000, canWrite: true }))
      .toBe('use_remote');
    expect(decideHomeAttentionPreferencesOnLoad({ local: edited, remote, syncedAt: 1_000, canWrite: false }))
      .toBe('use_remote');
  });

  it('seeds an empty Home Assistant only from an administrator who chose something', () => {
    const untouched = { preferences: DEFAULT_HOME_ATTENTION_PREFERENCES, updatedAt: 0 };
    const legacy = { preferences: customized, updatedAt: 0 };
    expect(decideHomeAttentionPreferencesOnLoad({ local: untouched, remote: null, syncedAt: 0, canWrite: true }))
      .toBe('keep_local');
    expect(decideHomeAttentionPreferencesOnLoad({ local: legacy, remote: null, syncedAt: 0, canWrite: true }))
      .toBe('share_local');
    expect(decideHomeAttentionPreferencesOnLoad({ local: legacy, remote: null, syncedAt: 0, canWrite: false }))
      .toBe('keep_local');
  });
});

describe('useHomeAttentionPreferencesSync', () => {
  it('moves this browser’s preferences into Home Assistant once, when it has none', async () => {
    storeLegacyPreferences(customized);
    const ha = fakeHomeAssistant();
    const first = mountSync(ha, true);

    await waitFor(() => expect(ha.shared()?.preferences).toEqual(customized));
    const shared = ha.shared()!;
    expect(shared.updatedAt).toBeGreaterThan(0);
    expect(shared.updatedByUserId).toBe('admin-id');
    // The local copy takes the stamp it was shared with, and is marked shared.
    expect(getHomeAttentionPreferencesRecord().updatedAt).toBe(shared.updatedAt);
    expect(window.localStorage.getItem(HOME_ATTENTION_PREFERENCES_SYNCED_STORAGE_KEY)).toBe(String(shared.updatedAt));

    first.unmount();
    const readsBefore = ha.reads();
    mountSync(ha, true);
    await waitFor(() => expect(ha.reads()).toBeGreaterThan(readsBefore));
    await waitMoreThanTheSaveDelay();
    expect(ha.writes()).toBe(1);
  });

  it('does not write untouched defaults into Home Assistant', async () => {
    const ha = fakeHomeAssistant();
    mountSync(ha, true);

    await waitFor(() => expect(ha.reads()).toBe(1));
    await waitMoreThanTheSaveDelay();
    expect(ha.writes()).toBe(0);
  });

  it('takes the shared value over this browser’s copy and keeps following it', async () => {
    storeLegacyPreferences({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, openingWarningMinutes: 5 });
    const ha = fakeHomeAssistant(
      sharedDocument({
        [HOME_ATTENTION_PREFERENCES_APP_ID]: { preferences: customized, updatedAt: 2_000, updatedByUserId: 'other' },
      }),
    );
    mountSync(ha, true);

    await waitFor(() => expect(getHomeAttentionPreferencesSnapshot()).toEqual(customized));
    expect(ha.writes()).toBe(0);

    // Another administrator changes it later, from a device whose clock runs
    // behind: the value this browser already agreed on still gives way.
    ha.state.document = sharedDocument(
      {
        [HOME_ATTENTION_PREFERENCES_APP_ID]: {
          preferences: { ...customized, enabled: true },
          updatedAt: 1_500,
          updatedByUserId: 'other',
        },
      },
      2,
    );
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => expect(getHomeAttentionPreferencesSnapshot().enabled).toBe(true));
    expect(ha.writes()).toBe(0);
  });

  it('shares an administrator’s change on top of whatever else was saved meanwhile', async () => {
    const ha = fakeHomeAssistant(
      sharedDocument({
        [HOME_ATTENTION_PREFERENCES_APP_ID]: { preferences: customized, updatedAt: 2_000, updatedByUserId: 'other' },
      }),
    );
    mountSync(ha, true);
    await waitFor(() => expect(getHomeAttentionPreferencesSnapshot()).toEqual(customized));

    // The dismissals sync saved the same document in between.
    ha.state.document = sharedDocument(
      { ...ha.state.document!.apps, 'home.attention.dismissals': { suppressions: [] } },
      2,
    );
    act(() => {
      setHomeAttentionPreferences({ ...customized, openingWarningMinutes: 30 });
    });

    await waitFor(() => expect(ha.shared()?.preferences.openingWarningMinutes).toBe(30), { timeout: 3_000 });
    expect(ha.shared()?.updatedByUserId).toBe('admin-id');
    expect(ha.state.document?.apps['home.attention.dismissals']).toEqual({ suppressions: [] });
    expect(ha.state.document?.revision).toBe(3);
  });

  it('never writes for a member, who reads the shared value instead', async () => {
    storeLegacyPreferences(customized);
    const empty = fakeHomeAssistant();
    const first = mountSync(empty, false);

    await waitFor(() => expect(empty.reads()).toBe(1));
    await waitMoreThanTheSaveDelay();
    expect(empty.writes()).toBe(0);
    // With nothing shared yet the member keeps what this browser had.
    expect(getHomeAttentionPreferencesSnapshot()).toEqual(customized);
    first.unmount();

    const ha = fakeHomeAssistant(
      sharedDocument({
        [HOME_ATTENTION_PREFERENCES_APP_ID]: {
          preferences: DEFAULT_HOME_ATTENTION_PREFERENCES,
          updatedAt: 2_000,
          updatedByUserId: 'admin-id',
        },
      }),
    );
    mountSync(ha, false);
    await waitFor(() => expect(getHomeAttentionPreferencesSnapshot()).toEqual(DEFAULT_HOME_ATTENTION_PREFERENCES));

    act(() => {
      setHomeAttentionPreferences(customized);
    });
    await waitMoreThanTheSaveDelay();
    expect(ha.writes()).toBe(0);
  });
});
