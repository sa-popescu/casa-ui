import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSharedHouseConfiguration,
  type DashboardLayoutConfiguration,
  type SharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import { HA_DASHBOARD_RESET_MARKER_KEY } from './dashboardReset';
import {
  createHaDashboardConfigurationRepository,
  isSameSharedHouseConfiguration,
} from './haDashboardConfigurationRepository';
import {
  createFakeSharedDocumentServer,
  fakeFingerprint,
  type FakeSharedDocumentServer,
} from './haSharedDocuments.fixture';
import {
  createLocalDashboardConfigurationCache,
  SHARED_HOUSE_CONFIGURATION_CACHE_KEY,
} from './localDashboardConfigurationCache';

const dashboard: DashboardLayoutConfiguration = {
  storageVersion: 14,
  sections: [],
  widgets: [],
  widgetTypeLayoutOverrides: {},
  widgetLayoutOverrides: {},
  responsiveLayouts: {},
};

function buildDocument(revision = 1): SharedHouseConfiguration {
  return createSharedHouseConfiguration({
    revision,
    updatedAt: '2026-08-04T10:00:00.000Z',
    updatedByUserId: 'owner',
    dashboard,
    security: {
      alarmEntityId: null,
      visibleSensorEntityIds: null,
      visibleCameraEntityIds: null,
    },
    rooms: { customRooms: [], hiddenEntitiesByRoom: {} },
  });
}

/** The integration for the three documents, the frontend system data for the reset marker only. */
function repositoryOn(server: FakeSharedDocumentServer, canManage = true) {
  const systemData: Record<string, unknown> = {};
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    const answer = server.handle(message);
    if (answer !== null) return answer;
    if (message.type === 'frontend/get_system_data' && message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
      return { value: systemData[message.key] ?? null };
    }
    if (message.type === 'frontend/set_system_data' && message.key === HA_DASHBOARD_RESET_MARKER_KEY) {
      systemData[message.key] = message.value;
      return null;
    }
    throw new Error(`the repository must not use ${String(message.type)} ${String(message.key ?? '')}`);
  });
  const repository = createHaDashboardConfigurationRepository({
    callApi,
    isConnected: () => true,
    canManageSharedConfiguration: () => canManage,
  });
  return { callApi, repository, systemData };
}

beforeEach(() => window.localStorage.clear());

describe('HA dashboard configuration repository', () => {
  it('loads an empty or existing layout from the integration', async () => {
    const existing = buildDocument(4);
    await expect(repositoryOn(createFakeSharedDocumentServer()).repository.loadSharedHouseConfiguration())
      .resolves.toEqual({ status: 'empty' });

    const { callApi, repository } = repositoryOn(createFakeSharedDocumentServer({ shared_house: existing }));
    await expect(repository.loadSharedHouseConfiguration()).resolves.toEqual({ status: 'found', document: existing });
    expect(callApi).toHaveBeenCalledWith(
      { type: 'casaui/config/get', document: 'shared_house' },
      { reportError: false, throwOnError: true },
    );
  });

  it('fails closed while offline or without administrative access', async () => {
    const callApi = vi.fn();
    const offlineRepository = createHaDashboardConfigurationRepository({
      callApi,
      isConnected: () => false,
      canManageSharedConfiguration: () => true,
    });
    await expect(offlineRepository.loadSharedHouseConfiguration()).resolves.toEqual({ status: 'offline' });

    const limitedRepository = createHaDashboardConfigurationRepository({
      callApi,
      isConnected: () => true,
      canManageSharedConfiguration: () => false,
    });
    await expect(limitedRepository.saveSharedHouseConfiguration(buildDocument(), null))
      .resolves.toEqual({ status: 'unauthorized' });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('reports read-only server storage for a connected limited user', async () => {
    const { repository } = repositoryOn(createFakeSharedDocumentServer({ shared_house: buildDocument(2) }), false);
    await expect(repository.probeSharedHouseConfiguration()).resolves.toBe('available_read_only');
  });

  it('detects stale revisions before writing', async () => {
    const current = buildDocument(5);
    const { callApi, repository } = repositoryOn(createFakeSharedDocumentServer({ shared_house: current }));

    await expect(repository.saveSharedHouseConfiguration(buildDocument(4), 3))
      .resolves.toEqual({ status: 'conflict', current });
    expect(callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set')).toBe(false);
  });

  it('treats the same revision with other content as a conflict when the base is known', async () => {
    const mine = buildDocument(5);
    const theirs = { ...buildDocument(5), updatedByUserId: 'other-device' };
    const { callApi, repository } = repositoryOn(createFakeSharedDocumentServer({ shared_house: theirs }));

    await expect(repository.saveSharedHouseConfiguration(buildDocument(6), 5, mine))
      .resolves.toEqual({ status: 'conflict', current: theirs });
    expect(callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set')).toBe(false);
    expect(isSameSharedHouseConfiguration(mine, theirs)).toBe(false);
    expect(isSameSharedHouseConfiguration(mine, buildDocument(5))).toBe(true);
  });

  it('fails closed without clearing when reset is unauthorized', async () => {
    const callApi = vi.fn();
    const repository = createHaDashboardConfigurationRepository({
      callApi,
      isConnected: () => true,
      canManageSharedConfiguration: () => false,
    });

    await expect(repository.resetAuthoritativeConfiguration('owner-1')).resolves.toEqual({
      status: 'unauthorized',
    });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('answers unsupported without the integration and never touches the old system data keys', async () => {
    const callApi = vi.fn(async (_message: Record<string, unknown>) => {
      throw { code: 'unknown_command', message: 'Unknown command.' };
    });
    const repository = createHaDashboardConfigurationRepository({
      callApi,
      isConnected: () => true,
      canManageSharedConfiguration: () => true,
    });

    await expect(repository.loadSharedHouseConfiguration()).resolves.toEqual({ status: 'unsupported' });
    await expect(repository.probeSharedHouseConfiguration()).resolves.toBe('unsupported');
    await expect(repository.loadDashboardRevisionHistory()).resolves.toEqual({ status: 'unsupported' });
    await expect(repository.saveSharedHouseConfiguration(buildDocument(1), null)).resolves.toEqual({ status: 'unsupported' });
    await expect(repository.archiveDashboardRevision(buildDocument(1))).resolves.toEqual({ status: 'unsupported' });
    // The reset stops before publishing a marker it could not follow up on.
    await expect(repository.resetAuthoritativeConfiguration('owner-1')).resolves.toEqual({ status: 'unsupported' });

    const messages = callApi.mock.calls.map(([message]) => message);
    expect(messages.every((message) => message.type === 'casaui/config/get')).toBe(true);
  });
});

describe('HA dashboard configuration repository through the Casa UI integration', () => {
  function historyWith(...revisions: number[]) {
    return {
      schema: 'premium-home-dashboard-revision-history',
      version: 1,
      updatedAt: '2026-08-04T10:00:00.000Z',
      entries: revisions.map((revision) => ({
        revision,
        createdAt: '2026-08-04T09:00:00.000Z',
        createdByUserId: 'owner',
        source: 'edit',
        dashboard,
      })),
    };
  }

  it('loads the layout from the integration', async () => {
    const server = createFakeSharedDocumentServer({ shared_house: buildDocument(4) });
    const { repository } = repositoryOn(server);
    await expect(repository.loadSharedHouseConfiguration()).resolves.toEqual({ status: 'found', document: buildDocument(4) });
    await expect(repositoryOn(createFakeSharedDocumentServer()).repository.loadSharedHouseConfiguration())
      .resolves.toEqual({ status: 'empty' });
  });

  it('publishes with the fingerprint of the preflight read and answers the stored document', async () => {
    const server = createFakeSharedDocumentServer({ shared_house: buildDocument(1) });
    const { callApi, repository } = repositoryOn(server);
    const next = {
      ...buildDocument(2),
      dashboard: {
        ...dashboard,
        widgets: [{
          id: 'lock', kind: 'lock', title: 'Porta', entityId: 'lock.door', status: 'Chiusa',
          isOn: false, layout: { i: 'lock', x: 0, y: 0, w: 1, h: 2 }, lockCode: '2580',
        }],
      },
    } as unknown as SharedHouseConfiguration;

    const result = await repository.saveSharedHouseConfiguration(next, 1, buildDocument(1));

    expect(result).toMatchObject({ status: 'saved', document: { revision: 2 } });
    const setCall = callApi.mock.calls.find(([message]) => message.type === 'casaui/config/set')?.[0];
    expect(setCall).toMatchObject({ document: 'shared_house', expected_fingerprint: fakeFingerprint(buildDocument(1)) });
    const storedWidget = (server.value('shared_house') as SharedHouseConfiguration).dashboard.widgets[0] as unknown as Record<string, unknown>;
    expect(storedWidget.lockCode).toBeUndefined();
    expect(storedWidget.status).toBeUndefined();
  });

  it('never overwrites a revision another device published in between', async () => {
    const server = createFakeSharedDocumentServer({ shared_house: buildDocument(1) });
    const { repository } = repositoryOn(server);
    const theirs = { ...buildDocument(2), updatedByUserId: 'tablet' };
    server.beforeNextWrite(() => server.put('shared_house', theirs));

    await expect(repository.saveSharedHouseConfiguration(buildDocument(2), 1))
      .resolves.toEqual({ status: 'conflict', current: theirs });
    expect(server.value('shared_house')).toEqual(theirs);
  });

  it('archives on top of an archive another device wrote at the same moment', async () => {
    const server = createFakeSharedDocumentServer({ dashboard_revisions: historyWith(2) });
    const { repository } = repositoryOn(server);
    server.beforeNextWrite(() => server.put('dashboard_revisions', historyWith(3, 2)));

    const result = await repository.archiveDashboardRevision(buildDocument(4));

    expect(result.status).toBe('archived');
    expect(result.status === 'archived' && result.document.entries.map((entry) => entry.revision)).toEqual([4, 3, 2]);
    expect(server.state.conflicts).toBe(1);
  });

  it('resets by clearing the three documents in the integration, the marker in the system data', async () => {
    const server = createFakeSharedDocumentServer({
      shared_house: buildDocument(4),
      dashboard_revisions: historyWith(3),
      app_configurations: { schema: 'casaui-app-configurations', revision: 2 },
    });
    const { callApi, repository, systemData } = repositoryOn(server);
    const progress: string[] = [];

    await expect(repository.resetAuthoritativeConfiguration('owner-1', (stage) => progress.push(stage)))
      .resolves.toMatchObject({ status: 'reset', marker: { status: 'complete' } });
    expect(progress).toEqual([
      'publishing_reset',
      'clearing_history',
      'clearing_shared_configuration',
      'verifying_server',
      'finalizing_reset',
    ]);
    expect(server.value('shared_house')).toBeNull();
    expect(server.value('dashboard_revisions')).toBeNull();
    expect(server.value('app_configurations')).toBeNull();
    expect(systemData[HA_DASHBOARD_RESET_MARKER_KEY]).toMatchObject({ status: 'complete', requestedByUserId: 'owner-1' });
    expect(callApi.mock.calls.filter(([message]) => message.type === 'casaui/config/set')
      .every(([message]) => message.value === null)).toBe(true);
  });

  it('stops the reset when the integration refuses to clear', async () => {
    const server = createFakeSharedDocumentServer({ dashboard_revisions: historyWith(3) }, { isAdmin: false });
    const { repository } = repositoryOn(server);
    await expect(repository.resetAuthoritativeConfiguration('owner-1')).resolves.toEqual({ status: 'unauthorized' });
    expect(server.value('dashboard_revisions')).not.toBeNull();
  });
});

describe('local dashboard configuration cache', () => {
  it('round-trips valid documents and ignores malformed cache data', () => {
    const cache = createLocalDashboardConfigurationCache(window.localStorage);
    cache.saveSharedHouseConfiguration(buildDocument(2));
    expect(cache.loadSharedHouseConfiguration()?.revision).toBe(2);

    window.localStorage.setItem(SHARED_HOUSE_CONFIGURATION_CACHE_KEY, '{bad-json');
    expect(cache.loadSharedHouseConfiguration()).toBeNull();
    cache.clearSharedHouseConfiguration();
    expect(window.localStorage.getItem(SHARED_HOUSE_CONFIGURATION_CACHE_KEY)).toBeNull();
  });
});
