import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_CONFIGURATIONS_SCHEMA,
  APP_CONFIGURATIONS_VERSION,
  createHaAppConfigurationsRepository,
  parseSharedAppConfigurationsDocument,
  type SharedAppConfigurationsDocument,
} from './haAppConfigurationsRepository';
import {
  createFakeSharedDocumentServer,
  fakeFingerprint,
  type FakeSharedDocumentServer,
} from './haSharedDocuments.fixture';

afterEach(() => vi.restoreAllMocks());

describe('HaAppConfigurationsRepository', () => {
  it('rejects malformed shared documents', () => {
    expect(parseSharedAppConfigurationsDocument({})).toBeNull();
    expect(parseSharedAppConfigurationsDocument({
      schema: APP_CONFIGURATIONS_SCHEMA,
      version: APP_CONFIGURATIONS_VERSION,
      revision: 1,
      updatedAt: 'invalid',
      updatedByUserId: 'owner',
      apps: {},
    })).toBeNull();
  });

  it('writes, verifies and reloads a house-wide app configuration', async () => {
    // Written by the mocked API: the cast keeps TypeScript from narrowing it to null.
    let stored = null as SharedAppConfigurationsDocument | null;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') return { value: stored };
      if (message.type === 'frontend/set_system_data') {
        stored = message.value as SharedAppConfigurationsDocument;
        return null;
      }
      throw new Error('unsupported');
    });
    const repository = createHaAppConfigurationsRepository({
      callApi,
      isConnected: () => true,
      canManage: () => true,
    });

    const saved = await repository.saveAppConfiguration(
      'irrigation',
      { rainSensorEntityId: 'binary_sensor.rain' },
      null,
      'owner-id',
    );

    expect(saved.status).toBe('saved');
    expect(stored?.revision).toBe(1);
    expect(stored?.apps.irrigation).toEqual({ rainSensorEntityId: 'binary_sensor.rain' });
    await expect(repository.load()).resolves.toMatchObject({
      status: 'found',
      document: { revision: 1, updatedByUserId: 'owner-id' },
    });
  });

  it('blocks writes without management permission', async () => {
    const callApi = vi.fn();
    const repository = createHaAppConfigurationsRepository({
      callApi,
      isConnected: () => true,
      canManage: () => false,
    });

    await expect(repository.saveAppConfiguration('irrigation', {}, null, 'limited-user'))
      .resolves.toEqual({ status: 'unauthorized' });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('detects a stale revision before writing', async () => {
    const stored: SharedAppConfigurationsDocument = {
      schema: APP_CONFIGURATIONS_SCHEMA,
      version: APP_CONFIGURATIONS_VERSION,
      revision: 3,
      updatedAt: new Date().toISOString(),
      updatedByUserId: 'other-device',
      apps: { irrigation: { weatherEntityId: 'weather.home' } },
    };
    const callApi = vi.fn(async (_message: Record<string, unknown>) => ({ value: stored }));
    const repository = createHaAppConfigurationsRepository({
      callApi,
      isConnected: () => true,
      canManage: () => true,
    });

    const result = await repository.saveAppConfiguration('irrigation', {}, 2, 'owner-id');
    expect(result.status).toBe('conflict');
    expect(callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });
});

describe('HaAppConfigurationsRepository through the Casa UI integration', () => {
  function documentAt(revision: number, apps: Record<string, unknown>): SharedAppConfigurationsDocument {
    return {
      schema: APP_CONFIGURATIONS_SCHEMA,
      version: APP_CONFIGURATIONS_VERSION,
      revision,
      updatedAt: '2026-09-30T08:00:00.000Z',
      updatedByUserId: 'owner-id',
      apps,
    };
  }

  function repositoryOn(server: FakeSharedDocumentServer, canManage = true) {
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      const answer = server.handle(message);
      if (answer !== null) return answer;
      throw new Error(`the integration path must not use ${String(message.type)}`);
    });
    return {
      callApi,
      repository: createHaAppConfigurationsRepository({ callApi, isConnected: () => true, canManage: () => canManage }),
    };
  }

  it('saves with the fingerprint of the document it read, and never touches the system data', async () => {
    const server = createFakeSharedDocumentServer({ app_configurations: documentAt(3, { 'tv.digitv': { favourites: [] } }) });
    const { callApi, repository } = repositoryOn(server);

    const saved = await repository.saveAppConfiguration('home.attention.dismissals', { suppressions: [] }, 3, 'owner-id');

    expect(saved).toMatchObject({ status: 'saved', document: { revision: 4 } });
    expect(server.value('app_configurations')).toMatchObject({
      revision: 4,
      apps: { 'tv.digitv': { favourites: [] }, 'home.attention.dismissals': { suppressions: [] } },
    });
    const setCall = callApi.mock.calls.find(([message]) => message.type === 'casaui/config/set')?.[0];
    expect(setCall?.expected_fingerprint).toBe(fakeFingerprint(documentAt(3, { 'tv.digitv': { favourites: [] } })));
  });

  it('turns a write that lost the race into a conflict carrying the winner', async () => {
    const server = createFakeSharedDocumentServer({ app_configurations: documentAt(3, {}) });
    const { repository } = repositoryOn(server);
    // Another device saves its TV favourites between this read and this write.
    server.beforeNextWrite(() => server.put('app_configurations', documentAt(4, { 'tv.digitv': { favourites: ['digi24'] } })));

    const result = await repository.saveAppConfiguration('home.attention.dismissals', { suppressions: [] }, 3, 'owner-id');

    expect(result).toMatchObject({ status: 'conflict', current: { revision: 4, apps: { 'tv.digitv': { favourites: ['digi24'] } } } });
    // Nothing was overwritten: the other device's favourites are still there.
    expect(server.value('app_configurations')).toMatchObject({ revision: 4, apps: { 'tv.digitv': { favourites: ['digi24'] } } });

    // The caller's retry on the revision the conflict revealed keeps both.
    const retry = await repository.saveAppConfiguration('home.attention.dismissals', { suppressions: [] }, 4, 'owner-id');
    expect(retry.status).toBe('saved');
    expect(server.value('app_configurations')).toMatchObject({
      revision: 5,
      apps: { 'tv.digitv': { favourites: ['digi24'] }, 'home.attention.dismissals': { suppressions: [] } },
    });
  });

  it('lets exactly one of two simultaneous first saves win', async () => {
    const server = createFakeSharedDocumentServer();
    const first = repositoryOn(server).repository;
    const second = repositoryOn(server).repository;

    const results = await Promise.all([
      first.saveAppConfiguration('tv.digitv', { favourites: ['a'] }, null, 'owner-id'),
      second.saveAppConfiguration('rooms.properties', { names: {} }, null, 'admin-id'),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['conflict', 'saved']);
    expect(server.state.writes).toBe(1);
  });

  it('reports the integration refusing a member as unauthorized', async () => {
    const server = createFakeSharedDocumentServer({}, { isAdmin: false });
    const { repository } = repositoryOn(server);
    await expect(repository.saveAppConfiguration('tv.digitv', {}, null, 'member')).resolves.toEqual({ status: 'unauthorized' });
    expect(server.value('app_configurations')).toBeNull();
  });

  it('keeps using the frontend system data when the integration has no such command', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    let stored: SharedAppConfigurationsDocument | null = documentAt(2, {});
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') return { value: stored };
      if (message.type === 'frontend/set_system_data') {
        stored = message.value as SharedAppConfigurationsDocument;
        return null;
      }
      throw new Error('Unknown command.');
    });
    const repository = createHaAppConfigurationsRepository({ callApi, isConnected: () => true, canManage: () => true });

    await expect(repository.saveAppConfiguration('tv.digitv', { favourites: [] }, 2, 'owner-id'))
      .resolves.toMatchObject({ status: 'saved', document: { revision: 3 } });
    expect(callApi.mock.calls.filter(([message]) => message.type === 'casaui/config/get')).toHaveLength(1);
    expect(callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set')).toBe(false);
  });
});
