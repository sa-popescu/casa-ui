import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HaSharedDocumentsClient,
  classifySharedDocumentFailure,
  parseSharedDocumentSnapshot,
} from './haSharedDocuments';
import { createFakeSharedDocumentServer, fakeFingerprint } from './haSharedDocuments.fixture';

const FINGERPRINT = 'a'.repeat(64);

function clientFor(callApi: (message: Record<string, unknown>) => Promise<unknown>, connected = true) {
  return new HaSharedDocumentsClient({ callApi, isConnected: () => connected });
}

afterEach(() => vi.restoreAllMocks());

describe('shared document answers', () => {
  it('accepts only a complete answer for the document asked for', () => {
    const answer = { document: 'shared_house', value: { a: 1 }, revision: 3, updated_at: '2026-09-30T08:00:00+00:00', fingerprint: FINGERPRINT };
    expect(parseSharedDocumentSnapshot(answer, 'shared_house')).toEqual({
      document: 'shared_house',
      value: { a: 1 },
      revision: 3,
      updatedAt: '2026-09-30T08:00:00+00:00',
      fingerprint: FINGERPRINT,
    });
    expect(parseSharedDocumentSnapshot(answer, 'app_configurations')).toBeNull();
    expect(parseSharedDocumentSnapshot({ ...answer, fingerprint: 'short' }, 'shared_house')).toBeNull();
    expect(parseSharedDocumentSnapshot({ ...answer, value: null }, 'shared_house')).toBeNull();
    expect(parseSharedDocumentSnapshot({ ...answer, value: [] }, 'shared_house')).toBeNull();
    expect(parseSharedDocumentSnapshot({ ...answer, revision: -1 }, 'shared_house')).toBeNull();
    expect(parseSharedDocumentSnapshot({ ...answer, value: null, fingerprint: null }, 'shared_house')).toMatchObject({ value: null });
    // What a fake or an older transport answers to anything: not the integration.
    expect(parseSharedDocumentSnapshot({ value: { a: 1 } }, 'shared_house')).toBeNull();
    expect(parseSharedDocumentSnapshot(null, 'shared_house')).toBeNull();
  });

  it('tells a missing command from a refusal and from a failure', () => {
    expect(classifySharedDocumentFailure({ code: 'unknown_command', message: 'Unknown command.' }, true)).toBe('unsupported');
    expect(classifySharedDocumentFailure(new Error('Unknown command.'), true)).toBe('unsupported');
    expect(classifySharedDocumentFailure(new Error('call-api message not allowed.'), true)).toBe('unsupported');
    expect(classifySharedDocumentFailure({ code: 'not_supported', message: 'Not supported yet: x' }, true)).toBe('unsupported');
    expect(classifySharedDocumentFailure({ code: 'unauthorized', message: 'Unauthorized' }, true)).toBe('unauthorized');
    expect(classifySharedDocumentFailure(new Error('Unauthorized: only a Home Assistant administrator'), true)).toBe('unauthorized');
    expect(classifySharedDocumentFailure({ code: 'invalid_format', message: 'The shared_house document was refused: bad' }, true)).toBe('error');
    expect(classifySharedDocumentFailure(new Error('Server error'), true)).toBe('error');
    expect(classifySharedDocumentFailure(new Error('Unknown command.'), false)).toBe('offline');
  });
});

describe('HaSharedDocumentsClient', () => {
  it('reads and writes through the integration, naming the fingerprint on writes', async () => {
    const server = createFakeSharedDocumentServer({ app_configurations: { schema: 'x', revision: 1 } });
    const callApi = vi.fn(async (message: Record<string, unknown>) => server.handle(message));
    const client = clientFor(callApi);

    const read = await client.read('app_configurations');
    expect(read).toMatchObject({ status: 'ok', snapshot: { value: { schema: 'x', revision: 1 } } });
    expect(callApi).toHaveBeenLastCalledWith(
      { type: 'casaui/config/get', document: 'app_configurations' },
      { reportError: false, throwOnError: true },
    );

    const fingerprint = read.status === 'ok' ? read.snapshot.fingerprint : null;
    const written = await client.write('app_configurations', { schema: 'x', revision: 2 }, fingerprint);
    expect(written).toMatchObject({ status: 'saved', snapshot: { value: { schema: 'x', revision: 2 } } });
    expect(callApi).toHaveBeenLastCalledWith(
      { type: 'casaui/config/set', document: 'app_configurations', value: { schema: 'x', revision: 2 }, expected_fingerprint: fingerprint },
      { reportError: false, throwOnError: true },
    );

    const stale = await client.write('app_configurations', { schema: 'x', revision: 2, other: true }, fingerprint);
    expect(stale).toMatchObject({ status: 'conflict', current: { value: { schema: 'x', revision: 2 } } });
  });

  it('answers unsupported without the integration, and never touches the frontend system data', async () => {
    const missing = vi.fn(async () => {
      throw { code: 'unknown_command', message: 'Unknown command.' };
    });
    const client = clientFor(missing);
    await expect(client.read('shared_house')).resolves.toEqual({ status: 'unsupported' });
    await expect(client.write('shared_house', {}, null)).resolves.toEqual({ status: 'unsupported' });
    await expect(client.clear('app_configurations')).resolves.toEqual({ status: 'unsupported' });
    const types = missing.mock.calls.map((call) => (call as unknown[])[0] as Record<string, unknown>).map((message) => message.type);
    expect(types).toEqual(['casaui/config/get', 'casaui/config/set', 'casaui/config/get']);

    // An older panel bridge refuses the type itself.
    const olderBridge = clientFor(async () => {
      throw new Error('call-api message not allowed.');
    });
    await expect(olderBridge.read('dashboard_revisions')).resolves.toEqual({ status: 'unsupported' });

    // Something that answers with another shape is not this integration either.
    const other = clientFor(async () => ({ value: null }));
    await expect(other.read('shared_house')).resolves.toEqual({ status: 'unsupported' });

    // A plain failure is reported as a failure.
    const failing = clientFor(async () => {
      throw new Error('Server error');
    });
    await expect(failing.read('shared_house')).resolves.toEqual({ status: 'error', reason: 'Server error' });
  });

  it('asks again on every read, so an integration loaded later is found', async () => {
    const server = createFakeSharedDocumentServer();
    let loaded = false;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (!loaded) throw new Error('Unknown command.');
      return server.handle(message);
    });
    const client = clientFor(callApi);
    await expect(client.read('shared_house')).resolves.toEqual({ status: 'unsupported' });
    loaded = true;
    await expect(client.read('shared_house')).resolves.toMatchObject({ status: 'ok' });
    loaded = false;
    await expect(client.read('shared_house')).resolves.toEqual({ status: 'unsupported' });
    expect(callApi).toHaveBeenCalledTimes(3);
  });

  it('reports an answer to a write that is not the stored document as invalid', async () => {
    const client = clientFor(async () => ({ status: 'saved' }));
    await expect(client.write('shared_house', {}, null)).resolves.toEqual({ status: 'error', reason: 'invalid_response' });
  });

  it('reports a member refused by the integration as unauthorized', async () => {
    const server = createFakeSharedDocumentServer({}, { isAdmin: false });
    const client = clientFor(async (message) => server.handle(message));
    await client.read('app_configurations');
    await expect(client.write('app_configurations', { a: 1 }, null)).resolves.toEqual({ status: 'unauthorized' });
    expect(server.value('app_configurations')).toBeNull();
  });

  it('clears whatever is stored, again after a write in between', async () => {
    const server = createFakeSharedDocumentServer({ shared_house: { revision: 4 } });
    const client = clientFor(async (message) => server.handle(message));
    server.beforeNextWrite(() => server.put('shared_house', { revision: 5 }));
    await expect(client.clear('shared_house')).resolves.toEqual({ status: 'cleared' });
    expect(server.value('shared_house')).toBeNull();
    expect(server.state.conflicts).toBe(1);
    await expect(client.clear('shared_house')).resolves.toEqual({ status: 'cleared' });
  });

  it('is offline without asking when Home Assistant is away', async () => {
    const callApi = vi.fn();
    const client = clientFor(callApi, false);
    await expect(client.read('shared_house')).resolves.toEqual({ status: 'offline' });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('computes the fake fingerprint like an opaque hash', () => {
    expect(fakeFingerprint({ a: 1, b: 2 })).toBe(fakeFingerprint({ b: 2, a: 1 }));
    expect(fakeFingerprint({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
    expect(fakeFingerprint({ a: 1 })).not.toBe(fakeFingerprint({ a: 2 }));
  });
});
