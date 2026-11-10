import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHaDashboardLayoutPersistence } from './useHaDashboardLayoutPersistence';
import {
  createNextSharedHouseConfiguration,
  createSharedHouseConfiguration,
  type DashboardLayoutConfiguration,
  type SharedHouseConfiguration,
} from '../services/dashboardConfigurationRepository';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../services/dashboard/storedLayout';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  completeDashboardResetMarker,
  createDashboardResetMarker,
} from '../services/dashboardReset';
import { acknowledgeAuthoritativeDashboardReset } from '../services/dashboardResetClient';
import { at } from '../test/must';
import {
  createFakeSharedDocumentServer,
  type FakeSharedDocumentServer,
} from '../services/haSharedDocuments.fixture';

function buildDashboard(title = 'Initial'): DashboardLayoutConfiguration {
  return {
    storageVersion: DASHBOARD_LAYOUT_STORAGE_VERSION,
    sections: [{ id: 'section', kind: 'stack-grid', title, layout: { i: 'section', x: 0, y: 0, w: 4, h: 4 } }],
    widgets: [],
    widgetTypeLayoutOverrides: {},
    widgetLayoutOverrides: {},
    responsiveLayouts: {},
  };
}

function buildDocument(dashboard = buildDashboard()): SharedHouseConfiguration {
  return createSharedHouseConfiguration({
    updatedByUserId: 'owner',
    dashboard,
    security: { alarmEntityId: null, visibleSensorEntityIds: null, visibleCameraEntityIds: null },
    rooms: { customRooms: [], hiddenEntitiesByRoom: {} },
  });
}

/**
 * Home Assistant with the Casa UI integration: the shared documents through a
 * fake of its store, the reset marker in the frontend system data, and
 * nothing else (any other system data key is a failure). `house` is the
 * stored layout; setting it is another device publishing. `afterHouseWrite`
 * runs once a layout write is stored, before Home Assistant answers it.
 */
function fakeHomeAssistant(initial: {
  house?: SharedHouseConfiguration | null;
  marker?: unknown;
  afterHouseWrite?: () => Promise<void>;
} = {}) {
  const server = createFakeSharedDocumentServer(initial.house ? { shared_house: initial.house } : {});
  let marker: unknown = initial.marker ?? null;
  const callApi = vi.fn(async (message: Record<string, unknown>): Promise<unknown> => {
    const answer = server.handle(message);
    if (answer !== null) {
      if (message.type === 'casaui/config/set' && message.document === 'shared_house') await initial.afterHouseWrite?.();
      return answer;
    }
    if (message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
      if (message.type === 'frontend/get_system_data') return { value: marker };
      if (message.type === 'frontend/set_system_data') {
        marker = message.value;
        return null;
      }
    }
    throw new Error(`Casa UI must not use ${String(message.type)} ${String(message.key ?? '')}`);
  });
  return {
    server,
    callApi,
    get house(): SharedHouseConfiguration {
      return server.value('shared_house') as SharedHouseConfiguration;
    },
    set house(value: SharedHouseConfiguration) {
      server.put('shared_house', value);
    },
    /** Another device's reset: the layout is gone. */
    clearHouse() {
      server.put('shared_house', null);
    },
    set marker(value: unknown) {
      marker = value;
    },
    wroteHouse() {
      return callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set' && message.document === 'shared_house');
    },
  };
}

describe('useHaDashboardLayoutPersistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('hydrates from HA and marks an edit saved only after the server stored it', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument() });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate,
        debounceMs: 5,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    const serverDashboard = buildDashboard();
    expect(onHydrate).toHaveBeenCalledWith(serverDashboard);
    rerender({ dashboard: serverDashboard });

    rerender({ dashboard: buildDashboard('Edited') });
    await waitFor(() => expect(result.current.status.phase).toBe('saved'));
    expect(ha.house.dashboard.sections[0]?.title).toBe('Edited');
    expect(ha.house.revision).toBe(2);
    expect(ha.wroteHouse()).toBe(true);
  });

  it('requires an explicit migration when HA has no Casa UI document', async () => {
    const ha = fakeHomeAssistant();
    const { callApi } = ha;
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard(),
      onHydrate: vi.fn(),
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('migration_required'));
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: false, code: 'migration_required' });
    });
    expect(ha.wroteHouse()).toBe(false);
  });

  it('recognizes an authoritative reset instead of migrating stale local data', async () => {
    const marker = completeDashboardResetMarker(
      createDashboardResetMarker('owner', 'reset-123456'),
    );
    const { callApi } = fakeHomeAssistant({ marker });
    const onHydrate = vi.fn();
    const onAuthoritativeReset = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard('Stale local layout'),
      onHydrate,
      onAuthoritativeReset,
    }));

    await waitFor(() => expect(onAuthoritativeReset).toHaveBeenCalledWith(marker));
    expect(onHydrate).not.toHaveBeenCalled();
    expect(result.current.serverRevision).toBeNull();
    expect(result.current.loadStatus).toBe('migration_required');
  });

  it('does not loop back to welcome after the same reset was already acknowledged', async () => {
    const marker = completeDashboardResetMarker(
      createDashboardResetMarker('owner', 'reset-acknowledged'),
    );
    acknowledgeAuthoritativeDashboardReset(window.localStorage, marker);
    const { callApi } = fakeHomeAssistant({ marker });
    const onAuthoritativeReset = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard('New setup'),
      onHydrate: vi.fn(),
      onAuthoritativeReset,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('migration_required'));
    expect(onAuthoritativeReset).not.toHaveBeenCalled();
  });

  it('detects a reset from another device during a remote update check', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const onAuthoritativeReset = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard('Local'),
      onHydrate: vi.fn(),
      onAuthoritativeReset,
      remoteCheckIntervalMs: 60_000,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    ha.clearHouse();
    const marker = completeDashboardResetMarker(
      createDashboardResetMarker('other-owner', 'reset-654321'),
    );
    ha.marker = marker;
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(true);
    });
    expect(onAuthoritativeReset).toHaveBeenCalledWith(marker);
  });

  it('hydrates a limited user but never attempts an authoritative write', async () => {
    const stored = buildDocument();
    const ha = fakeHomeAssistant({ house: stored });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        isConnected: true,
        canManage: false,
        userId: 'limited',
        callApi,
        dashboard,
        onHydrate,
        debounceMs: 5,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('read_only'));
    expect(onHydrate).toHaveBeenCalledWith(stored.dashboard);
    rerender({ dashboard: buildDashboard('Forbidden edit') });
    await new Promise((resolve) => window.setTimeout(resolve, 15));
    expect(ha.wroteHouse()).toBe(false);
  });

  it('applies a newer Home Assistant revision when the page resumes without a local draft', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard('Local'),
      onHydrate,
      remoteCheckIntervalMs: 60_000,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    ha.house = createNextSharedHouseConfiguration(
      ha.house,
      { ...ha.house, dashboard: buildDashboard('Version 2') },
      'other-admin',
    );
    act(() => {
      window.dispatchEvent(new Event('pageshow'));
    });

    await waitFor(() => expect(result.current.serverRevision).toBe(2));
    expect(result.current.pendingRemoteUpdate).toBeNull();
    expect(result.current.lastAppliedRemoteRevision).toBe(2);
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Version 2' })],
    }));
  });

  it('does not report its own in-flight publication as a remote update', async () => {
    let sharedWriteStarted = false;
    let releaseSharedWrite!: () => void;
    const sharedWriteGate = new Promise<void>((resolve) => {
      releaseSharedWrite = resolve;
    });
    const { callApi } = fakeHomeAssistant({
      house: buildDocument(buildDashboard('Version 1')),
      // The layout is stored, but Home Assistant answers only once released.
      afterHouseWrite: async () => {
        sharedWriteStarted = true;
        await sharedWriteGate;
      },
    });
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        deferRemoteUpdates: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    rerender({ dashboard: buildDashboard('Version 1') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    rerender({ dashboard: buildDashboard('My published edit') });

    const savePromise = result.current.saveNow();
    await waitFor(() => expect(sharedWriteStarted).toBe(true));
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(false);
    });
    expect(result.current.pendingRemoteUpdate).toBeNull();

    releaseSharedWrite();
    await act(async () => {
      await expect(savePromise).resolves.toMatchObject({ ok: true });
    });
    expect(result.current.serverRevision).toBe(2);
    expect(result.current.pendingRemoteUpdate).toBeNull();
  });

  it('acknowledges a publication from the same client without showing it as remote', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      deferRemoteUpdates: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      clientId: 'desktop-client',
      callApi,
      dashboard: buildDashboard('Version 1'),
      onHydrate,
      remoteCheckIntervalMs: 60_000,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    const hydrateCallsBeforeCheck = onHydrate.mock.calls.length;
    ha.house = createNextSharedHouseConfiguration(
      ha.house,
      { ...ha.house, dashboard: buildDashboard('Version 2') },
      'owner',
      undefined,
      { source: 'edit', originClientId: 'desktop-client' },
    );

    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(false);
    });
    expect(result.current.serverRevision).toBe(2);
    expect(result.current.pendingRemoteUpdate).toBeNull();
    expect(result.current.lastAppliedRemoteRevision).toBeNull();
    expect(onHydrate).toHaveBeenCalledTimes(hydrateCallsBeforeCheck);
  });

  it('treats a newer server revision with the same local layout as already saved', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        deferRemoteUpdates: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        clientId: 'desktop-client',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    rerender({ dashboard: buildDashboard('Version 1') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });

    const draft = buildDashboard('Published draft');
    rerender({ dashboard: draft });
    ha.house = createNextSharedHouseConfiguration(
      ha.house,
      { ...ha.house, dashboard: draft },
      'owner',
      undefined,
      { source: 'edit', originClientId: 'different-runtime-id' },
    );
    callApi.mockClear();

    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(result.current.serverRevision).toBe(2);
    expect(result.current.pendingRemoteUpdate).toBeNull();
    expect(ha.wroteHouse()).toBe(false);
  });

  it('keeps a newer server revision pending while editing and blocks the stale save', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result, rerender } = renderHook(
      ({ dashboard, editing }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        deferRemoteUpdates: editing,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate,
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Local'), editing: true } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    ha.house = createNextSharedHouseConfiguration(
      ha.house,
      { ...ha.house, dashboard: buildDashboard('Version 2') },
      'other-admin',
    );
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(true);
    });

    expect(result.current.serverRevision).toBe(1);
    expect(result.current.pendingRemoteUpdate).toMatchObject({ revision: 2, updatedByUserId: 'other-admin' });
    rerender({ dashboard: buildDashboard('My draft'), editing: true });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: false, code: 'server_conflict' });
    });
    expect(ha.house.revision).toBe(2);

    rerender({ dashboard: buildDashboard('My draft'), editing: false });
    await waitFor(() => expect(result.current.serverRevision).toBe(2));
    expect(result.current.pendingRemoteUpdate).toBeNull();
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Version 2' })],
    }));
  });

  it('clears a pending conflict when the local draft already matches that revision', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        deferRemoteUpdates: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        clientId: 'desktop-client',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Version 1') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    ha.house = createNextSharedHouseConfiguration(
      ha.house,
      { ...ha.house, dashboard: buildDashboard('Version 2') },
      'owner',
      undefined,
      { source: 'edit', originClientId: 'mobile-client' },
    );
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(true);
    });
    expect(result.current.pendingRemoteUpdate?.revision).toBe(2);

    rerender({ dashboard: buildDashboard('Version 2') });
    await waitFor(() => expect(result.current.pendingRemoteUpdate).toBeNull());
    expect(result.current.serverRevision).toBe(2);
    expect(result.current.lastAppliedRemoteRevision).toBeNull();
  });

  it('ignores live entity fields while confirming hydration and deciding whether to save', async () => {
    const stored = buildDocument();
    const serverDashboard: DashboardLayoutConfiguration = {
      ...stored.dashboard,
      widgets: [{
        id: 'light-card',
        kind: 'light',
        title: 'Lampada',
        entityId: 'light.living_room',
        status: 'Spenta',
        isOn: false,
        value: 0,
        unit: '%',
        layout: { i: 'light-card', x: 0, y: 0, w: 2, h: 2 },
      }],
    };
    stored.dashboard = serverDashboard;
    const ha = fakeHomeAssistant({ house: stored });
    const { callApi } = ha;
    const serverWidget = at(serverDashboard.widgets, 0);
    const liveDashboard: DashboardLayoutConfiguration = {
      ...serverDashboard,
      widgets: [{
        ...serverWidget,
        status: 'Accesa',
        isOn: true,
        value: 73,
        // Automatic Light expansion is a render normalization, not an edit.
        layout: { ...serverWidget.layout, h: 4 },
      }],
    };
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        debounceMs: 5,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    rerender({ dashboard: liveDashboard });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(ha.wroteHouse()).toBe(false);
  });

  it('transfers the current local layout only after an explicit initialization', async () => {
    const ha = fakeHomeAssistant();
    const { callApi } = ha;
    const dashboard = buildDashboard('Local layout');
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard,
      onHydrate: vi.fn(),
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('migration_required'));
    await act(async () => {
      await expect(result.current.initializeFromCurrentDashboard()).resolves.toMatchObject({ ok: true });
    });
    expect(result.current.loadStatus).toBe('ready');
    expect(ha.house.dashboard.sections[0]?.title).toBe('Local layout');
  });

  it('keeps edits local until saveNow when continuous autosave is disabled', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument() });
    const { callApi } = ha;
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        debounceMs: 5,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    rerender({ dashboard: buildDashboard() });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    callApi.mockClear();

    rerender({ dashboard: buildDashboard('Draft') });
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    expect(callApi).not.toHaveBeenCalled();

    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(ha.house.dashboard.sections[0]?.title).toBe('Draft');
    expect(ha.wroteHouse()).toBe(true);
  });

  it('restores an archived layout as a new increasing revision', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Original')) });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate,
      }),
      { initialProps: { dashboard: buildDashboard('Local') } },
    );

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    rerender({ dashboard: buildDashboard('Original') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    rerender({ dashboard: buildDashboard('Updated') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    await waitFor(() => expect(result.current.revisions.map((entry) => entry.revision)).toEqual([2, 1]));

    await act(async () => {
      await expect(result.current.restoreRevision(1)).resolves.toMatchObject({ ok: true });
    });
    expect(ha.house.revision).toBe(3);
    expect(ha.house.publication).toMatchObject({ source: 'rollback', restoredFromRevision: 1 });
    expect(ha.house.dashboard.sections[0]?.title).toBe('Original');
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Original' })],
    }));

    await waitFor(() => expect(result.current.revisions.map((entry) => entry.revision)).toEqual([3, 2, 1]));
    await act(async () => {
      await expect(result.current.restoreRevision(1)).resolves.toMatchObject({ ok: true });
    });
    expect(ha.house.revision).toBe(4);
    expect(ha.house.publication).toMatchObject({ source: 'rollback', restoredFromRevision: 1 });
  });

  it('says the integration is missing instead of reading or writing anywhere else', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'casaui/config/get' || message.type === 'casaui/config/set') {
        throw { code: 'unknown_command', message: 'Unknown command.' };
      }
      if (message.type === 'frontend/get_system_data' && message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
        return { value: null };
      }
      throw new Error(`Casa UI must not use ${String(message.type)} ${String(message.key ?? '')}`);
    });
    const onHydrate = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: { ...buildDashboard(), sections: [] },
      onHydrate,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('unsupported'));
    expect(result.current.status).toMatchObject({ phase: 'error', code: 'server_unsupported' });
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Generated'))).resolves.toMatchObject({
        ok: false,
        code: 'server_unsupported',
      });
      await expect(result.current.initializeFromCurrentDashboard()).resolves.toMatchObject({
        ok: false,
        code: 'server_unsupported',
      });
    });
    expect(onHydrate).not.toHaveBeenCalled();
    expect(callApi.mock.calls.every(([message]) =>
      message.type === 'casaui/config/get' || message.key === HA_DASHBOARD_RESET_MARKER_KEY)).toBe(true);
  });
});

describe('useHaDashboardLayoutPersistence shared presentation settings', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  // `store.document` is the layout Home Assistant holds; setting it is another
  // device publishing.
  function createHaStore(initial: SharedHouseConfiguration) {
    const ha = fakeHomeAssistant({ house: initial });
    const store = {
      get document() {
        return ha.house;
      },
      set document(value: SharedHouseConfiguration) {
        ha.house = value;
      },
    };
    return { store, callApi: ha.callApi };
  }

  it('writes security settings on top of the published layout without touching it', async () => {
    const serverDashboard = buildDashboard('Published');
    const { store, callApi } = createHaStore(buildDocument(serverDashboard));
    const onHydrate = vi.fn();
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: buildDashboard('Unsaved local draft'),
      onHydrate,
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    expect(result.current.sharedPresentation?.security.visibleSensorEntityIds).toBeNull();

    await act(async () => {
      await expect(result.current.publishSecurityPresentation((current) => ({
        ...current,
        visibleSensorEntityIds: ['binary_sensor.front_door'],
      }))).resolves.toMatchObject({ ok: true });
    });

    expect(store.document.revision).toBe(2);
    expect(store.document.security.visibleSensorEntityIds).toEqual(['binary_sensor.front_door']);
    // The local draft is not published along with it.
    expect(store.document.dashboard.sections[0]?.title).toBe('Published');
    expect(result.current.sharedPresentation?.security.visibleSensorEntityIds).toEqual(['binary_sensor.front_door']);
    expect(result.current.serverRevision).toBe(2);
    expect(result.current.status.phase).not.toBe('saving');
    expect(onHydrate).toHaveBeenCalledTimes(1);
  });

  it('keeps a settings change another device made to a different field', async () => {
    const serverDashboard = buildDashboard('Published');
    const { store, callApi } = createHaStore(buildDocument(serverDashboard));
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: serverDashboard,
      onHydrate: vi.fn(),
    }));
    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));

    store.document = createNextSharedHouseConfiguration(
      store.document,
      {
        dashboard: store.document.dashboard,
        security: { ...store.document.security, alarmEntityId: 'alarm_control_panel.home' },
        rooms: store.document.rooms,
      },
      'other-device',
    );

    await act(async () => {
      await expect(result.current.publishRoomsHiddenEntities((current) => ({
        ...current,
        kitchen: ['light.ceiling'],
      }))).resolves.toMatchObject({ ok: true });
    });

    expect(store.document.revision).toBe(3);
    expect(store.document.security.alarmEntityId).toBe('alarm_control_panel.home');
    expect(store.document.rooms.hiddenEntitiesByRoom).toEqual({ kitchen: ['light.ceiling'] });
    expect(result.current.sharedPresentation?.rooms.hiddenEntitiesByRoom).toEqual({ kitchen: ['light.ceiling'] });
  });

  it('does not write while the editor keeps a newer remote layout pending', async () => {
    const serverDashboard = buildDashboard('Published');
    const { store, callApi } = createHaStore(buildDocument(serverDashboard));
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      deferRemoteUpdates: true,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: serverDashboard,
      onHydrate: vi.fn(),
    }));
    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));

    store.document = createNextSharedHouseConfiguration(
      store.document,
      { dashboard: buildDashboard('Remote layout'), security: store.document.security, rooms: store.document.rooms },
      'other-device',
    );

    await act(async () => {
      await expect(result.current.publishSecurityPresentation((current) => ({
        ...current,
        alarmEntityId: 'alarm_control_panel.home',
      }))).resolves.toMatchObject({ ok: false, code: 'server_conflict' });
    });
    expect(store.document.revision).toBe(2);
    expect(store.document.security.alarmEntityId).toBeNull();
    expect(result.current.pendingRemoteUpdate?.revision).toBe(2);
  });

  it('refuses to write for a user who cannot manage the house configuration', async () => {
    const { store, callApi } = createHaStore(buildDocument());
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: false,
      userId: 'guest',
      callApi,
      dashboard: buildDashboard(),
      onHydrate: vi.fn(),
    }));
    await waitFor(() => expect(result.current.loadStatus).toBe('read_only'));
    // Read-only devices still see the house settings.
    expect(result.current.sharedPresentation).not.toBeNull();

    await act(async () => {
      await expect(result.current.publishSecurityPresentation((current) => ({
        ...current,
        alarmEntityId: 'alarm_control_panel.home',
      }))).resolves.toMatchObject({ ok: false, code: 'server_unauthorized' });
    });
    expect(store.document.revision).toBe(1);
  });
});

describe('useHaDashboardLayoutPersistence and publications that raced', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  // A save of the layout that is on screen confirms the hydration, as MainBoard
  // does, so the next save is an edit and not the loaded layout normalised.
  async function confirmHydration(result: { current: { saveNow: () => Promise<unknown> } }) {
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
  }

  // Another device's publication of the same revision number, as the old
  // frontend system data's check-then-write let through before the
  // integration's compare-and-set (a store may still hold one).
  function theirsAt(base: SharedHouseConfiguration, title: string) {
    return { ...base, updatedByUserId: 'tablet', dashboard: buildDashboard(title) };
  }

  it('takes a same-revision document with other content as a remote change', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const onHydrate = vi.fn();
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate,
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Version 1') } },
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));

    ha.house = theirsAt(ha.house, 'Theirs');
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(true);
    });
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Theirs' })],
    }));
    // Nothing new the second time: the same document is not reported again.
    rerender({ dashboard: buildDashboard('Theirs') });
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(false);
    });
    await confirmHydration(result);

    // The next publication builds on their document instead of replacing it.
    rerender({ dashboard: buildDashboard('Mine, after theirs') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(ha.house.revision).toBe(2);
    expect(ha.house.dashboard.sections[0]?.title).toBe('Mine, after theirs');
  });

  it('does not publish over a same-revision document it has not seen yet', async () => {
    const ha = fakeHomeAssistant({ house: buildDocument(buildDashboard('Version 1')) });
    const { callApi } = ha;
    const { result, rerender } = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        deferRemoteUpdates: true,
        isConnected: true,
        canManage: true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate: vi.fn(),
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: buildDashboard('Version 1') } },
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    await confirmHydration(result);

    const theirs = theirsAt(ha.house, 'Theirs');
    ha.house = theirs;
    rerender({ dashboard: buildDashboard('My draft') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: false, code: 'server_conflict' });
    });
    expect(ha.house).toEqual(theirs);
    expect(ha.wroteHouse()).toBe(false);
    expect(result.current.pendingRemoteUpdate).toMatchObject({ revision: 1, updatedByUserId: 'tablet' });
  });

  describe('through the Casa UI integration', () => {
    function mountOn(server: FakeSharedDocumentServer, editing = false) {
      const callApi = vi.fn(async (message: Record<string, unknown>) => {
        const answer = server.handle(message);
        if (answer !== null) return answer;
        if (message.type === 'frontend/get_system_data' && message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
          return { value: null };
        }
        throw new Error(`the integration path must not use ${String(message.type)}`);
      });
      const onHydrate = vi.fn();
      const hook = renderHook(
        ({ dashboard }) => useHaDashboardLayoutPersistence({
          active: true,
          autoSaveEnabled: false,
          deferRemoteUpdates: editing,
          isConnected: true,
          canManage: true,
          userId: 'owner',
          callApi,
          dashboard,
          onHydrate,
          remoteCheckIntervalMs: 60_000,
        }),
        { initialProps: { dashboard: buildDashboard('Version 1') } },
      );
      return { ...hook, callApi, onHydrate };
    }

    it('publishes and archives with compare-and-set', async () => {
      const server = createFakeSharedDocumentServer({ shared_house: buildDocument(buildDashboard('Version 1')) });
      const { result, rerender, callApi } = mountOn(server);
      await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
      await confirmHydration(result);

      rerender({ dashboard: buildDashboard('Version 2') });
      await act(async () => {
        await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
      });

      const stored = server.value('shared_house') as SharedHouseConfiguration;
      expect(stored.revision).toBe(2);
      expect(stored.dashboard.sections[0]?.title).toBe('Version 2');
      expect(server.value('dashboard_revisions')).toMatchObject({ entries: [expect.objectContaining({ revision: 1 })] });
      expect(result.current.serverRevision).toBe(2);
      expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
    });

    it('loses a simultaneous publication without overwriting the winner', async () => {
      const initial = buildDocument(buildDashboard('Version 1'));
      const server = createFakeSharedDocumentServer({ shared_house: initial });
      const { result, rerender } = mountOn(server, true);
      await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
      await confirmHydration(result);

      // The tablet publishes revision 2 between this device's last read and its write.
      const theirs = createNextSharedHouseConfiguration(
        initial,
        { dashboard: buildDashboard('Tablet'), security: initial.security, rooms: initial.rooms },
        'tablet',
      );
      server.beforeNextWrite(() => server.put('shared_house', theirs), 'shared_house');
      rerender({ dashboard: buildDashboard('Phone') });
      await act(async () => {
        await expect(result.current.saveNow()).resolves.toMatchObject({ ok: false, code: 'server_conflict' });
      });

      expect(server.value('shared_house')).toMatchObject({ revision: 2, updatedByUserId: 'tablet' });
      expect((server.value('shared_house') as SharedHouseConfiguration).dashboard.sections[0]?.title).toBe('Tablet');
      expect(result.current.pendingRemoteUpdate).toMatchObject({ revision: 2, updatedByUserId: 'tablet' });
    });
  });
});

describe('useHaDashboardLayoutPersistence on a house without a layout', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  function emptyDashboard(): DashboardLayoutConfiguration {
    return { ...buildDashboard(), sections: [] };
  }

  // Answers the integration's shared documents with `server`, the reset
  // marker with `resetMarker`; nothing else is allowed on this path.
  function mountOnIntegration(
    server: FakeSharedDocumentServer,
    options: { dashboard?: DashboardLayoutConfiguration; canManage?: boolean; resetMarker?: unknown } = {},
  ) {
    const writes: Record<string, unknown>[] = [];
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'casaui/config/set') writes.push(message);
      const answer = server.handle(message);
      if (answer !== null) return answer;
      if (message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
        if (message.type === 'frontend/get_system_data') return { value: options.resetMarker ?? null };
        if (message.type === 'frontend/set_system_data') return undefined;
      }
      throw new Error(`the integration path must not use ${String(message.type)}`);
    });
    const onHydrate = vi.fn();
    const hook = renderHook(
      ({ dashboard }) => useHaDashboardLayoutPersistence({
        active: true,
        autoSaveEnabled: false,
        isConnected: true,
        canManage: options.canManage ?? true,
        userId: 'owner',
        callApi,
        dashboard,
        onHydrate,
        remoteCheckIntervalMs: 60_000,
      }),
      { initialProps: { dashboard: options.dashboard ?? emptyDashboard() } },
    );
    return { ...hook, callApi, onHydrate, writes };
  }

  it('publishes the generated Home as the first document through compare-and-set', async () => {
    const server = createFakeSharedDocumentServer();
    const { result, rerender, writes } = mountOnIntegration(server);

    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));
    // Nothing to migrate, so nothing is reported as failed.
    expect(result.current.status.phase).toBe('idle');

    const generated = buildDashboard('Generated');
    rerender({ dashboard: generated });
    await act(async () => {
      await expect(result.current.publishLayout(generated)).resolves.toMatchObject({ ok: true });
    });

    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ type: 'casaui/config/set', document: 'shared_house', expected_fingerprint: null });
    const stored = server.value('shared_house') as SharedHouseConfiguration;
    expect(stored).toMatchObject({ revision: 1, updatedByUserId: 'owner', publication: { source: 'edit' } });
    expect(stored.dashboard.sections[0]?.title).toBe('Generated');
    expect(result.current.loadStatus).toBe('ready');
    expect(result.current.serverRevision).toBe(1);

    // The next edit continues that document instead of creating another one.
    const edited = buildDashboard('Edited');
    rerender({ dashboard: edited });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(server.value('shared_house')).toMatchObject({ revision: 2 });
  });

  it('never publishes the first document to the frontend system data without the integration', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') return { value: null };
      if (message.type === 'frontend/set_system_data') return undefined;
      // A transport without the shared documents: not the integration's answer.
      return null;
    });
    const { result } = renderHook(() => useHaDashboardLayoutPersistence({
      active: true,
      autoSaveEnabled: false,
      isConnected: true,
      canManage: true,
      userId: 'owner',
      callApi,
      dashboard: emptyDashboard(),
      onHydrate: vi.fn(),
    }));

    await waitFor(() => expect(result.current.loadStatus).toBe('unsupported'));
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Generated'))).resolves.toMatchObject({
        ok: false,
        code: 'server_unsupported',
      });
    });
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
    expect(callApi.mock.calls
      .filter(([message]) => message.type === 'frontend/get_system_data')
      .every(([message]) => message.key === HA_DASHBOARD_RESET_MARKER_KEY)).toBe(true);
  });

  it('creates the first document when edit mode is entered before Home was generated', async () => {
    const server = createFakeSharedDocumentServer();
    const { result } = mountOnIntegration(server);
    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));

    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: true });
    });
    expect(server.value('shared_house')).toMatchObject({ revision: 1, dashboard: { sections: [] } });
    expect(result.current.loadStatus).toBe('ready');
  });

  it('takes over a first document another device published meanwhile, without replacing it', async () => {
    const server = createFakeSharedDocumentServer();
    const { result, onHydrate } = mountOnIntegration(server);
    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));

    const theirs = { ...buildDocument(buildDashboard('Tablet')), updatedByUserId: 'tablet' };
    server.beforeNextWrite(() => server.put('shared_house', theirs), 'shared_house');
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Phone'))).resolves.toMatchObject({
        ok: false,
        code: 'server_conflict',
      });
    });

    expect(server.value('shared_house')).toMatchObject({ revision: 1, updatedByUserId: 'tablet' });
    expect(onHydrate).toHaveBeenCalledWith(theirs.dashboard);
    expect(result.current.loadStatus).toBe('ready');
    expect(result.current.serverRevision).toBe(1);
  });

  it('counts the same Home published first by another device as published', async () => {
    const server = createFakeSharedDocumentServer();
    const { result, onHydrate } = mountOnIntegration(server);
    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));

    const generated = buildDashboard('Generated');
    server.beforeNextWrite(
      () => server.put('shared_house', { ...buildDocument(generated), updatedByUserId: 'tablet' }),
      'shared_house',
    );
    await act(async () => {
      await expect(result.current.publishLayout(generated)).resolves.toMatchObject({ ok: true });
    });
    expect(server.value('shared_house')).toMatchObject({ revision: 1, updatedByUserId: 'tablet' });
    expect(onHydrate).not.toHaveBeenCalled();
    expect(result.current.loadStatus).toBe('ready');
  });

  it('keeps the explicit migration when this browser holds a layout of its own', async () => {
    const server = createFakeSharedDocumentServer();
    const { result, writes } = mountOnIntegration(server, { dashboard: buildDashboard('Local layout') });

    await waitFor(() => expect(result.current.loadStatus).toBe('migration_required'));
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Generated'))).resolves.toMatchObject({
        ok: false,
        code: 'migration_required',
      });
    });
    expect(writes).toHaveLength(0);
    expect(server.value('shared_house')).toBeNull();
  });

  it('never creates the document for a user who cannot edit the layout', async () => {
    const server = createFakeSharedDocumentServer();
    const { result, writes } = mountOnIntegration(server, { canManage: false });

    await waitFor(() => expect(result.current.loadStatus).toBe('read_only'));
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Generated'))).resolves.toMatchObject({ ok: false });
    });
    expect(writes).toHaveLength(0);
  });

  it('builds a fresh Home after a reset this device already acknowledged', async () => {
    const marker = completeDashboardResetMarker(createDashboardResetMarker('owner', 'reset-first-run'));
    acknowledgeAuthoritativeDashboardReset(window.localStorage, marker);
    const server = createFakeSharedDocumentServer();
    const { result } = mountOnIntegration(server, { resetMarker: marker });

    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));
    await act(async () => {
      await expect(result.current.publishLayout(buildDashboard('Generated'))).resolves.toMatchObject({ ok: true });
    });
    expect(server.value('shared_house')).toMatchObject({ revision: 1 });
  });
});
