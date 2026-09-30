import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHaDashboardLayoutPersistence } from './useHaDashboardLayoutPersistence';
import {
  createNextSharedHouseConfiguration,
  createSharedHouseConfiguration,
  type DashboardLayoutConfiguration,
  type SharedHouseConfiguration,
} from '../services/dashboardConfigurationRepository';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../services/dashboardStorage';
import { HA_DASHBOARD_REVISION_HISTORY_KEY } from '../services/dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  completeDashboardResetMarker,
  createDashboardResetMarker,
} from '../services/dashboardReset';
import { acknowledgeAuthoritativeDashboardReset } from '../services/dashboardResetClient';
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

describe('useHaDashboardLayoutPersistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('hydrates from HA and marks an edit saved only after server verification', async () => {
    let stored = buildDocument();
    let storedHistory: unknown = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? storedHistory : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) storedHistory = message.value;
        else stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      return null;
    });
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
    expect(stored.dashboard.sections[0]?.title).toBe('Edited');
    expect(stored.revision).toBe(2);
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(true);
  });

  it('requires an explicit migration when HA has no Casa UI document', async () => {
    const callApi = vi.fn(async (_message: Record<string, unknown>) => ({ value: null }));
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
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });

  it('recognizes an authoritative reset instead of migrating stale local data', async () => {
    const marker = completeDashboardResetMarker(
      createDashboardResetMarker('owner', 'reset-123456'),
    );
    const callApi = vi.fn(async (message: Record<string, unknown>) => ({
      value: message.key === HA_DASHBOARD_RESET_MARKER_KEY ? marker : null,
    }));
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
    const callApi = vi.fn(async (message: Record<string, unknown>) => ({
      value: message.key === HA_DASHBOARD_RESET_MARKER_KEY ? marker : null,
    }));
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
    let stored: SharedHouseConfiguration | null = buildDocument(buildDashboard('Version 1'));
    let marker: ReturnType<typeof completeDashboardResetMarker> | null = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.key === HA_DASHBOARD_RESET_MARKER_KEY) return { value: marker };
      if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) return { value: null };
      return { value: stored };
    });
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
    stored = null;
    marker = completeDashboardResetMarker(
      createDashboardResetMarker('other-owner', 'reset-654321'),
    );
    await act(async () => {
      await expect(result.current.checkForRemoteUpdate()).resolves.toBe(true);
    });
    expect(onAuthoritativeReset).toHaveBeenCalledWith(marker);
  });

  it('hydrates a limited user but never attempts an authoritative write', async () => {
    const stored = buildDocument();
    const callApi = vi.fn(async (_message: Record<string, unknown>) => ({ value: stored }));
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
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });

  it('applies a newer Home Assistant revision when the page resumes without a local draft', async () => {
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      return undefined;
    });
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
    stored = createNextSharedHouseConfiguration(
      stored,
      { ...stored, dashboard: buildDashboard('Version 2') },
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
    let stored = buildDocument(buildDashboard('Version 1'));
    let storedHistory: unknown = null;
    let sharedWriteStarted = false;
    let releaseSharedWrite!: () => void;
    const sharedWriteGate = new Promise<void>((resolve) => {
      releaseSharedWrite = resolve;
    });
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? storedHistory : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) {
          storedHistory = message.value;
        } else {
          stored = message.value as SharedHouseConfiguration;
          sharedWriteStarted = true;
          await sharedWriteGate;
        }
      }
      return undefined;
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
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      return undefined;
    });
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
    stored = createNextSharedHouseConfiguration(
      stored,
      { ...stored, dashboard: buildDashboard('Version 2') },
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
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      return undefined;
    });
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
    stored = createNextSharedHouseConfiguration(
      stored,
      { ...stored, dashboard: draft },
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
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });

  it('keeps a newer server revision pending while editing and blocks the stale save', async () => {
    let stored = buildDocument(buildDashboard('Version 1'));
    let storedHistory: unknown = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? storedHistory : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) storedHistory = message.value;
        else stored = message.value as SharedHouseConfiguration;
      }
      return undefined;
    });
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
    stored = createNextSharedHouseConfiguration(
      stored,
      { ...stored, dashboard: buildDashboard('Version 2') },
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
    expect(stored.revision).toBe(2);

    rerender({ dashboard: buildDashboard('My draft'), editing: false });
    await waitFor(() => expect(result.current.serverRevision).toBe(2));
    expect(result.current.pendingRemoteUpdate).toBeNull();
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Version 2' })],
    }));
  });

  it('clears a pending conflict when the local draft already matches that revision', async () => {
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      return undefined;
    });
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
    stored = createNextSharedHouseConfiguration(
      stored,
      { ...stored, dashboard: buildDashboard('Version 2') },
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
    const callApi = vi.fn(async (_message: Record<string, unknown>) => ({ value: stored }));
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
    const liveDashboard: DashboardLayoutConfiguration = {
      ...serverDashboard,
      widgets: [{
        ...serverDashboard.widgets[0],
        status: 'Accesa',
        isOn: true,
        value: 73,
        // Automatic Light expansion is a render normalization, not an edit.
        layout: { ...serverDashboard.widgets[0].layout, h: 4 },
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
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });

  it('transfers the current local layout only after an explicit initialization', async () => {
    // Written by the mocked API: the cast keeps TypeScript from narrowing it to null.
    let stored = null as SharedHouseConfiguration | null;
    let resetMarker: unknown = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_RESET_MARKER_KEY ? resetMarker : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_RESET_MARKER_KEY) resetMarker = message.value;
        else stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      return null;
    });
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
    expect(stored?.dashboard.sections[0]?.title).toBe('Local layout');
  });

  it('keeps edits local until saveNow when continuous autosave is disabled', async () => {
    let stored = buildDocument();
    let storedHistory: unknown = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? storedHistory : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) storedHistory = message.value;
        else stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      return null;
    });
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
    expect(stored.dashboard.sections[0]?.title).toBe('Draft');
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(true);
  });

  it('restores an archived layout as a new increasing revision', async () => {
    let stored = buildDocument(buildDashboard('Original'));
    let storedHistory: unknown = null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? storedHistory : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key === HA_DASHBOARD_REVISION_HISTORY_KEY) storedHistory = message.value;
        else stored = message.value as SharedHouseConfiguration;
      }
      return undefined;
    });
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
    expect(stored.revision).toBe(3);
    expect(stored.publication).toMatchObject({ source: 'rollback', restoredFromRevision: 1 });
    expect(stored.dashboard.sections[0]?.title).toBe('Original');
    expect(onHydrate).toHaveBeenLastCalledWith(expect.objectContaining({
      sections: [expect.objectContaining({ title: 'Original' })],
    }));

    await waitFor(() => expect(result.current.revisions.map((entry) => entry.revision)).toEqual([3, 2, 1]));
    await act(async () => {
      await expect(result.current.restoreRevision(1)).resolves.toMatchObject({ ok: true });
    });
    expect(stored.revision).toBe(4);
    expect(stored.publication).toMatchObject({ source: 'rollback', restoredFromRevision: 1 });
  });
});

describe('useHaDashboardLayoutPersistence shared presentation settings', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  function createHaStore(initial: SharedHouseConfiguration) {
    const store = { document: initial };
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : store.document };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key !== HA_DASHBOARD_REVISION_HISTORY_KEY) store.document = message.value as SharedHouseConfiguration;
        return undefined;
      }
      return null;
    });
    return { store, callApi };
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

  // Another device's publication of the same revision number, which the
  // frontend system data's check-then-write let through.
  function theirsAt(base: SharedHouseConfiguration, title: string) {
    return { ...base, updatedByUserId: 'tablet', dashboard: buildDashboard(title) };
  }

  it('takes a same-revision document with other content as a remote change', async () => {
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key !== HA_DASHBOARD_REVISION_HISTORY_KEY) stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      throw new Error('Unknown command.');
    });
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

    stored = theirsAt(stored, 'Theirs');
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
    expect(stored.revision).toBe(2);
    expect(stored.dashboard.sections[0]?.title).toBe('Mine, after theirs');
  });

  it('does not publish over a same-revision document it has not seen yet', async () => {
    let stored = buildDocument(buildDashboard('Version 1'));
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_REVISION_HISTORY_KEY ? null : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key !== HA_DASHBOARD_REVISION_HISTORY_KEY) stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      throw new Error('Unknown command.');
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
      { initialProps: { dashboard: buildDashboard('Version 1') } },
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('ready'));
    await confirmHydration(result);

    const theirs = theirsAt(stored, 'Theirs');
    stored = theirs;
    rerender({ dashboard: buildDashboard('My draft') });
    await act(async () => {
      await expect(result.current.saveNow()).resolves.toMatchObject({ ok: false, code: 'server_conflict' });
    });
    expect(stored).toBe(theirs);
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

  it('publishes the first document through the frontend system data without the integration', async () => {
    // Written by the mocked API: the cast keeps TypeScript from narrowing it to null.
    let stored = null as SharedHouseConfiguration | null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') {
        return { value: message.key === HA_DASHBOARD_RESET_MARKER_KEY ? null : stored };
      }
      if (message.type === 'frontend/set_system_data') {
        if (message.key !== HA_DASHBOARD_RESET_MARKER_KEY) stored = message.value as SharedHouseConfiguration;
        return undefined;
      }
      // An integration without the shared documents: not its answer shape.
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

    await waitFor(() => expect(result.current.loadStatus).toBe('first_run'));
    const generated = buildDashboard('Generated');
    await act(async () => {
      await expect(result.current.publishLayout(generated)).resolves.toMatchObject({ ok: true });
    });

    expect(stored).toMatchObject({ revision: 1, publication: { source: 'edit' } });
    expect(stored?.dashboard.sections[0]?.title).toBe('Generated');
    expect(result.current.loadStatus).toBe('ready');
    expect(callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set')).toBe(false);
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
