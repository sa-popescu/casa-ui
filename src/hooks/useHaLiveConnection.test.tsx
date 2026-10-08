import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HA_CONNECTION_OFFLINE_DELAY_MS } from '../services/haConnectionState';
import { at, must } from '../test/must';
import { useHaLiveConnection } from './useHaLiveConnection';
import { MAX_BRIDGE_STATES, REQUEST_TIMEOUT_MS } from './useHaPanelBridgeConnection';

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, Set<(connection: unknown, data?: unknown) => void>>();
  const connection = {
    connected: true,
    addEventListener: vi.fn((type: string, listener: (connection: unknown, data?: unknown) => void) => {
      const entries = listeners.get(type) ?? new Set();
      entries.add(listener);
      listeners.set(type, entries);
    }),
    removeEventListener: vi.fn((type: string, listener: (connection: unknown, data?: unknown) => void) => {
      listeners.get(type)?.delete(listener);
    }),
    close: vi.fn(),
    reconnect: vi.fn(),
    ping: vi.fn(async () => true),
    sendMessagePromise: vi.fn(async (_message: Record<string, unknown>): Promise<unknown> => []),
    // What the hook reads for a REST call: the session the socket was opened with.
    options: { auth: null as unknown },
  };
  const emit = (type: string, data?: unknown) => {
    if (type === 'disconnected') connection.connected = false;
    if (type === 'ready') connection.connected = true;
    listeners.get(type)?.forEach((listener) => listener(connection, data));
  };
  return {
    listeners,
    connection,
    emit,
    callService: vi.fn(
      async (_connection: unknown, _domain: string, _service: string, _data: unknown): Promise<unknown> => undefined,
    ),
    createConnection: vi.fn(async () => connection),
    subscribeEntities: vi.fn((_connection: unknown, callback: (entities: Record<string, unknown>) => void) => {
      callback({
        'light.test': {
          entity_id: 'light.test',
          state: 'on',
          attributes: { friendly_name: 'Test light' },
          last_changed: '2026-07-21T10:00:00Z',
          last_updated: '2026-07-21T10:00:00Z',
          context: { id: 'test', parent_id: null, user_id: null },
        },
      });
      return vi.fn();
    }),
  };
});

vi.mock('home-assistant-js-websocket', () => ({
  ERR_CANNOT_CONNECT: 1,
  ERR_INVALID_AUTH: 2,
  ERR_CONNECTION_LOST: 3,
  ERR_HASS_HOST_REQUIRED: 4,
  ERR_INVALID_HTTPS_TO_HTTP: 5,
  ERR_INVALID_AUTH_CALLBACK: 6,
  callService: mocks.callService,
  createConnection: mocks.createConnection,
  createLongLivedTokenAuth: vi.fn(() => ({ type: 'token' })),
  getAuth: vi.fn(async () => ({ type: 'oauth' })),
  subscribeEntities: mocks.subscribeEntities,
}));

function resetLibrary() {
  vi.useFakeTimers();
  mocks.listeners.clear();
  mocks.connection.connected = true;
  mocks.connection.options = { auth: null };
  mocks.connection.close.mockClear();
  mocks.connection.reconnect.mockClear();
  mocks.connection.ping.mockClear();
  mocks.connection.sendMessagePromise.mockClear();
  mocks.callService.mockClear();
  mocks.createConnection.mockClear();
  mocks.subscribeEntities.mockClear();
}

function restoreTimers() {
  cleanup();
  vi.useRealTimers();
}

// Connected with a pasted token, and the calls the hook made on the way
// (the area list) forgotten, so a test sees only what it sends itself.
async function connected() {
  const hook = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'token' }));
  await act(async () => hook.result.current.connect());
  mocks.connection.sendMessagePromise.mockClear();
  return hook.result;
}

function haState(entityId: string) {
  return {
    entity_id: entityId,
    state: 'on',
    attributes: {},
    last_changed: '2026-07-21T10:00:00Z',
    last_updated: '2026-07-21T10:00:00Z',
    context: { id: 'test', parent_id: null, user_id: null },
  };
}

describe('useHaLiveConnection lifecycle', () => {
  beforeEach(resetLibrary);
  afterEach(restoreTimers);

  it('keeps the last snapshot while reconnecting and moves to offline after the grace period', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'token' }));
    await act(async () => result.current.connect());

    expect(result.current.status).toBe('connected');
    expect(result.current.store.getEntity('light.test')).toBeTruthy();

    act(() => mocks.emit('disconnected'));
    expect(result.current.status).toBe('reconnecting');
    expect(result.current.store.getEntity('light.test')).toBeTruthy();
    await act(async () => {
      expect(await result.current.callService('light', 'turn_off', { entity_id: 'light.test' })).toBe(false);
    });
    expect(mocks.callService).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(HA_CONNECTION_OFFLINE_DELAY_MS));
    expect(result.current.status).toBe('offline');

    act(() => mocks.emit('ready'));
    expect(result.current.status).toBe('connected');
  });

  it('requires a new login only for a fatal authentication error', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));
    await act(async () => result.current.connect());

    act(() => mocks.emit('reconnect-error', 2));
    expect(result.current.status).toBe('reauth_required');
  });

  it('keeps an explicit user disconnect separate and clears the live snapshot', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'token' }));
    await act(async () => result.current.connect());

    act(() => result.current.disconnect());
    expect(result.current.status).toBe('disconnected_by_user');
    expect(result.current.store.getSnapshot()).toEqual({});
  });
});

describe('what the direct connection lets through', () => {
  beforeEach(resetLibrary);
  afterEach(restoreTimers);

  it('never sends a message type the panel would refuse', async () => {
    const result = await connected();

    let answer: unknown = 'unset';
    await act(async () => {
      answer = await result.current.callApi({ type: 'auth/long_lived_access_token', client_name: 'x', lifespan: 365 });
    });

    expect(answer).toBeNull();
    expect(mocks.connection.sendMessagePromise).not.toHaveBeenCalled();
    expect(result.current.error).toBe('This Home Assistant request type is not allowed.');
  });

  it('refuses quietly when the caller reports its own errors, and throws when asked to', async () => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callApi({ type: 'auth/refresh_tokens' }, { reportError: false })).toBeNull();
    });
    expect(result.current.error).toBeNull();

    await act(async () => {
      await expect(
        result.current.callApi({ type: 'auth/refresh_tokens' }, { reportError: false, throwOnError: true }),
      ).rejects.toThrow('This Home Assistant request type is not allowed.');
    });
    expect(result.current.error).toBeNull();
    expect(mocks.connection.sendMessagePromise).not.toHaveBeenCalled();
  });

  it('refuses a message before it asks whether the connection is up', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'token' }));

    await act(async () => {
      await expect(result.current.callApi({ type: 'auth/refresh_tokens' }, { throwOnError: true })).rejects.toThrow(
        'This Home Assistant request type is not allowed.',
      );
    });
  });

  it('sends a message type the panel allows', async () => {
    const result = await connected();
    mocks.connection.sendMessagePromise.mockResolvedValueOnce([{ area_id: 'kitchen' }]);

    let answer: unknown;
    await act(async () => {
      answer = await result.current.callApi({ type: 'config/area_registry/list' });
    });

    expect(answer).toEqual([{ area_id: 'kitchen' }]);
    expect(mocks.connection.sendMessagePromise).toHaveBeenCalledWith({ type: 'config/area_registry/list' });
    expect(result.current.error).toBeNull();
  });

  it.each([
    ['a service name with a space', 'light', 'turn on', {}],
    ['a domain with a dot', 'light.kitchen', 'turn_on', {}],
    ['data that is not an object', 'light', 'turn_on', [] as unknown as Record<string, unknown>],
  ])('never sends a service call with %s', async (_name, domain, service, data) => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callService(domain, service, data)).toBe(false);
    });

    expect(mocks.callService).not.toHaveBeenCalled();
    expect(result.current.error).toBe('Invalid Home Assistant service request.');
  });

  it('sends a well-formed service call', async () => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callService('light', 'turn_on', { entity_id: 'light.test' })).toBe(true);
    });

    expect(mocks.callService).toHaveBeenCalledWith(mocks.connection, 'light', 'turn_on', { entity_id: 'light.test' });
  });
});

describe('a command Home Assistant refuses on the direct connection', () => {
  beforeEach(resetLibrary);
  afterEach(restoreTimers);

  it('is an Error with the message and the code Home Assistant gave', async () => {
    const result = await connected();
    mocks.connection.sendMessagePromise.mockRejectedValueOnce({ code: 'unknown_command', message: 'Unknown command.' });

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .callApi({ type: 'casaui/device/list' }, { throwOnError: true })
        .catch((error: unknown) => error);
    });

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('Unknown command.');
    expect((failure as Error & { code?: unknown }).code).toBe('unknown_command');
    // The real text, not "the request failed".
    expect(result.current.error).toBe('Unknown command.');
  });

  it.each([
    ['a number, for a command that was still queued', 3],
    ['a result, for a command the socket closed under', { type: 'result', success: false, error: { code: 3, message: 'Connection lost' } }],
  ])('is a connection error when the library gives %s', async (_name, rejection) => {
    const result = await connected();
    mocks.connection.sendMessagePromise.mockRejectedValueOnce(rejection);

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .callApi({ type: 'casaui/device/list' }, { throwOnError: true })
        .catch((error: unknown) => error);
    });

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('The Home Assistant connection is unavailable.');
    expect((failure as Error & { code?: unknown }).code).toBe(3);
  });

  it('passes an Error on as it is', async () => {
    const result = await connected();
    const original = new Error('Device is not registered');
    mocks.connection.sendMessagePromise.mockRejectedValueOnce(original);

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .callApi({ type: 'casaui/device/list' }, { throwOnError: true })
        .catch((error: unknown) => error);
    });

    expect(failure).toBe(original);
  });

  it('answers null and shows the message when the caller does not ask for the error', async () => {
    const result = await connected();
    mocks.connection.sendMessagePromise.mockRejectedValueOnce({ code: 'not_found', message: 'Entity not found.' });

    await act(async () => {
      expect(await result.current.callApi({ type: 'casaui/device/list' })).toBeNull();
    });

    expect(result.current.error).toBe('Entity not found.');
  });

  it('shows what Home Assistant said about a refused service call', async () => {
    const result = await connected();
    mocks.callService.mockRejectedValueOnce({ code: 'service_not_found', message: 'Service light.dance not found.' });

    await act(async () => {
      expect(await result.current.callService('light', 'dance', {})).toBe(false);
    });

    expect(result.current.error).toBe('Service light.dance not found.');
  });
});

describe('a request the direct connection never hears back about', () => {
  beforeEach(resetLibrary);
  afterEach(() => {
    restoreTimers();
    vi.unstubAllGlobals();
  });

  it('counts a service call as sent once the wait is over', async () => {
    const result = await connected();
    mocks.callService.mockReturnValueOnce(new Promise(() => undefined));

    let sent: boolean | 'waiting' = 'waiting';
    act(() => {
      void result.current.callService('light', 'turn_on', { entity_id: 'light.test' }).then((value) => {
        sent = value;
      });
    });
    await act(async () => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1));
    expect(sent).toBe('waiting');

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(sent).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('rejects a command with a timeout, and drops the answer that comes too late', async () => {
    const result = await connected();
    let answerLate: (reason: unknown) => void = () => undefined;
    mocks.connection.sendMessagePromise.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        answerLate = reject;
      }),
    );

    let failure: unknown = 'waiting';
    act(() => {
      void result.current
        .callApi({ type: 'casaui/device/list' }, { throwOnError: true })
        .catch((error: unknown) => {
          failure = error;
        });
    });
    await act(async () => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS));

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('The request to Home Assistant timed out.');

    // A late refusal has nobody waiting for it. Unhandled, it would fail this test.
    await act(async () => {
      answerLate({ code: 'unknown_error', message: 'Too late.' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error).toBe('The request to Home Assistant timed out.');
  });

  it('leaves no timer behind for a command that was answered', async () => {
    const result = await connected();
    const timersBefore = vi.getTimerCount();

    await act(async () => {
      await result.current.callApi({ type: 'casaui/device/list' });
      await result.current.callService('light', 'turn_on', { entity_id: 'light.test' });
    });

    expect(vi.getTimerCount()).toBe(timersBefore);
  });

  it('aborts a REST request that takes too long', async () => {
    const result = await connected();
    mocks.connection.options = {
      auth: { data: { hassUrl: 'https://ha.example.test', refresh_token: '' }, accessToken: 'pasted', expired: false },
    };
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }),
    );

    let failure: unknown = 'waiting';
    act(() => {
      void result.current.callRest('GET', 'config/automation/config/morning').catch((error: unknown) => {
        failure = error;
      });
    });
    await act(async () => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1));
    expect(failure).toBe('waiting');
    expect(must(signal, 'the fetch signal').aborted).toBe(false);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(must(signal, 'the fetch signal').aborted).toBe(true);
    expect((failure as Error).message).toBe('The request to Home Assistant timed out.');
  });
});

describe('the states the direct connection hands to the store', () => {
  beforeEach(resetLibrary);
  afterEach(() => {
    restoreTimers();
    vi.restoreAllMocks();
  });

  it('keeps entities shaped domain.object_id and drops the rest', async () => {
    mocks.subscribeEntities.mockImplementationOnce((_connection, callback) => {
      callback({
        'light.kitchen': haState('light.kitchen'),
        'Light.Kitchen': haState('Light.Kitchen'),
        'no_domain': haState('no_domain'),
        'sensor.a.b': haState('sensor.a.b'),
        'sensor.text_only': 'on',
        'sensor.nothing': null,
      });
      return vi.fn();
    });

    const result = await connected();

    expect(Object.keys(result.current.store.getSnapshot())).toEqual(['light.kitchen']);
  });

  it('refuses a snapshot larger than the panel would accept, and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tooMany: Record<string, unknown> = {};
    for (let index = 0; index <= MAX_BRIDGE_STATES; index += 1) {
      tooMany[`sensor.reading_${index}`] = haState(`sensor.reading_${index}`);
    }
    let deliver: (entities: Record<string, unknown>) => void = () => undefined;
    mocks.subscribeEntities.mockImplementationOnce((_connection, callback) => {
      deliver = callback;
      callback(tooMany);
      return vi.fn();
    });

    const result = await connected();
    expect(result.current.store.getSnapshot()).toEqual({});

    act(() => deliver({ ...tooMany }));
    expect(result.current.store.getSnapshot()).toEqual({});
    const refusals = warn.mock.calls.filter((call) => String(at(call, 0)).includes('snapshot refused'));
    expect(refusals).toHaveLength(1);

    // Back under the limit, the home is shown again.
    act(() => deliver({ 'light.kitchen': haState('light.kitchen') }));
    expect(Object.keys(result.current.store.getSnapshot())).toEqual(['light.kitchen']);
  });

  it('takes exactly as many entities as the panel would', async () => {
    const full: Record<string, unknown> = {};
    for (let index = 0; index < MAX_BRIDGE_STATES; index += 1) {
      full[`sensor.reading_${index}`] = haState(`sensor.reading_${index}`);
    }
    mocks.subscribeEntities.mockImplementationOnce((_connection, callback) => {
      callback(full);
      return vi.fn();
    });

    const result = await connected();

    expect(Object.keys(result.current.store.getSnapshot())).toHaveLength(MAX_BRIDGE_STATES);
  });
});
