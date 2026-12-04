import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HA_CONNECTION_OFFLINE_DELAY_MS, HA_CONNECTION_RESUME_PROBE_TIMEOUT_MS } from '../services/haConnectionState';
import { HASS_TOKENS_KEY } from '../services/haLive';
import { at, must } from '../test/must';
import { useHaLiveConnection } from './useHaLiveConnection';
import { MAX_BRIDGE_STATES, REQUEST_TIMEOUT_MS } from '../services/panelBridgePayloads';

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
    createConnection: vi.fn(async (): Promise<typeof connection> => connection),
    createLongLivedTokenAuth: vi.fn(() => ({ type: 'token' })),
    getAuth: vi.fn(async () => ({ type: 'oauth' })),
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
  createLongLivedTokenAuth: mocks.createLongLivedTokenAuth,
  getAuth: mocks.getAuth,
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
  mocks.createLongLivedTokenAuth.mockClear();
  mocks.getAuth.mockClear();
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

  it('checks the socket at once when the app returns to the foreground and replaces a dead one', async () => {
    const result = await connected();
    expect(result.current.status).toBe('connected');

    // The phone suspended the app: the socket looks open but never answers.
    mocks.connection.ping.mockImplementationOnce(() => new Promise<boolean>(() => undefined));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(mocks.connection.ping).toHaveBeenCalledTimes(1);
    expect(mocks.connection.reconnect).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(HA_CONNECTION_RESUME_PROBE_TIMEOUT_MS);
    });
    expect(result.current.status).toBe('reconnecting');
    expect(mocks.connection.reconnect).toHaveBeenCalledWith(true);

    act(() => mocks.emit('ready'));
    expect(result.current.status).toBe('connected');
  });

  it('leaves a socket that answers on return alone', async () => {
    const result = await connected();
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await act(async () => {
      vi.advanceTimersByTime(HA_CONNECTION_RESUME_PROBE_TIMEOUT_MS);
    });
    expect(mocks.connection.ping).toHaveBeenCalledTimes(1);
    expect(mocks.connection.reconnect).not.toHaveBeenCalled();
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

const SESSION_EXPIRED = 'The Home Assistant session is no longer valid. Please sign in again.';
const HALF_AN_HOUR_MS = 30 * 60_000;
// What an earlier sign-in left in storage. The values are made up.
const STORED_SESSION = JSON.stringify({
  hassUrl: 'https://ha.example.test',
  clientId: 'https://ha.example.test/',
  expires: 1,
  refresh_token: 'stored-refresh',
  access_token: 'stored-access',
  expires_in: 1800,
});

const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');

function insideFrame() {
  Object.defineProperty(window, 'parent', { configurable: true, value: {} });
}

function leaveFrame() {
  if (originalParent) {
    Object.defineProperty(window, 'parent', originalParent);
  }
}

// A session as the library holds it: an access token that runs out, and a
// refresh token to get the next one with. `renewal` stands in for Home
// Assistant's answer to that request.
function session(msLeft: number, renewal: () => Promise<void> = async () => undefined) {
  const auth = {
    data: {
      hassUrl: 'https://ha.example.test',
      clientId: 'https://ha.example.test/',
      refresh_token: 'refresh',
      access_token: 'old',
      expires: Date.now() + msLeft,
      expires_in: 1800,
    },
    get accessToken() {
      return auth.data.access_token;
    },
    refreshAccessToken: vi.fn(async () => {
      await renewal();
      auth.data = { ...auth.data, access_token: 'new', expires: Date.now() + HALF_AN_HOUR_MS };
    }),
  };
  return auth;
}

// A token pasted into Settings: no refresh token, and no end worth naming.
function pastedToken() {
  return {
    data: {
      hassUrl: 'https://ha.example.test',
      clientId: null,
      refresh_token: '',
      access_token: 'pasted',
      expires: Date.now() + 1e11,
      expires_in: 1e11,
    },
    accessToken: 'pasted',
    refreshAccessToken: vi.fn(async () => undefined),
  };
}

// Home Assistant's REST side: answers each request in turn with the next status.
function restAnswers(...statuses: number[]) {
  const remaining = [...statuses];
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
    const status = remaining.shift() ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => (status === 200 ? { id: 'morning' } : { message: '' }),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function bearerOf(fetchMock: ReturnType<typeof restAnswers>, call: number) {
  const [, init] = at(fetchMock.mock.calls, call);
  return (init.headers as Record<string, string>).Authorization;
}

const AUTOMATION = 'config/automation/config/morning';

describe('a REST call on a session whose access token runs out', () => {
  beforeEach(resetLibrary);
  afterEach(() => {
    restoreTimers();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('sends the token as it is while it has time left', async () => {
    const result = await connected();
    const auth = session(HALF_AN_HOUR_MS);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200);

    await act(async () => {
      expect(await result.current.callRest('GET', AUTOMATION)).toEqual({ id: 'morning' });
    });

    expect(auth.refreshAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bearerOf(fetchMock, 0)).toBe('Bearer old');
  });

  it.each([
    ['has expired', -1_000],
    ['has thirty seconds left', 30_000],
  ])('renews the token first when it %s, and sends the new one', async (_name, msLeft) => {
    const result = await connected();
    const auth = session(msLeft);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200);

    await act(async () => {
      await result.current.callRest('GET', AUTOMATION);
    });

    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bearerOf(fetchMock, 0)).toBe('Bearer new');
  });

  it('renews once after a 401 and tries once more', async () => {
    const result = await connected();
    const auth = session(HALF_AN_HOUR_MS);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(401, 200);

    await act(async () => {
      expect(await result.current.callRest('GET', AUTOMATION)).toEqual({ id: 'morning' });
    });

    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bearerOf(fetchMock, 0)).toBe('Bearer old');
    expect(bearerOf(fetchMock, 1)).toBe('Bearer new');
  });

  it('shows the second 401 and does not renew again', async () => {
    const result = await connected();
    const auth = session(HALF_AN_HOUR_MS);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(401, 401, 200);

    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow('HTTP 401');
    });

    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('takes a 401 right after a renewal as the answer', async () => {
    const result = await connected();
    const auth = session(30_000);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(401, 200);

    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow('HTTP 401');
    });

    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks for one renewal when several calls find the token due together', async () => {
    const result = await connected();
    const auth = session(-1_000);
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200, 200, 200);

    await act(async () => {
      await Promise.all([
        result.current.callRest('GET', AUTOMATION),
        result.current.callRest('GET', 'config/automation/config/evening'),
        result.current.callRest('GET', 'config/automation/config/night'),
      ]);
    });

    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect([0, 1, 2].map((call) => bearerOf(fetchMock, call))).toEqual(['Bearer new', 'Bearer new', 'Bearer new']);
  });

  it('stops at a renewal Home Assistant refuses, and ends nothing by itself', async () => {
    window.localStorage.setItem(HASS_TOKENS_KEY, STORED_SESSION);
    const result = await connected();
    // The library's ERR_INVALID_AUTH: the refresh token was refused.
    const auth = session(-1_000, async () => {
      throw 2;
    });
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200);

    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow(SESSION_EXPIRED);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
    expect(result.current.status).toBe('connected');

    // The next call does not ask Home Assistant again: each try is a failed login in its log.
    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow(SESSION_EXPIRED);
    });
    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tries a renewal again after one that only failed to get through', async () => {
    const result = await connected();
    let attempts = 0;
    const auth = session(-1_000, async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Unable to fetch tokens');
    });
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200);

    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow('Unable to fetch tokens');
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      expect(await result.current.callRest('GET', AUTOMATION)).toEqual({ id: 'morning' });
    });
    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(2);
  });

  it('never renews a pasted token, whatever Home Assistant answers', async () => {
    const result = await connected();
    const auth = pastedToken();
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(401, 200);

    await act(async () => {
      await expect(result.current.callRest('GET', AUTOMATION)).rejects.toThrow('HTTP 401');
    });

    expect(auth.refreshAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bearerOf(fetchMock, 0)).toBe('Bearer pasted');
  });

  it('counts a renewal that never answers against the time the request has', async () => {
    const result = await connected();
    const auth = session(-1_000, () => new Promise(() => undefined));
    mocks.connection.options = { auth };
    const fetchMock = restAnswers(200);

    let failure: unknown = 'waiting';
    act(() => {
      void result.current.callRest('GET', AUTOMATION).catch((error: unknown) => {
        failure = error;
      });
    });
    await act(async () => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS));

    expect((failure as Error).message).toBe('The request to Home Assistant timed out.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the stored session and a frame', () => {
  beforeEach(() => {
    resetLibrary();
    window.localStorage.setItem(HASS_TOKENS_KEY, STORED_SESSION);
  });
  afterEach(() => {
    restoreTimers();
    leaveFrame();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('is never read inside a frame: connecting without a pasted token stops there', async () => {
    insideFrame();
    const storage = {
      get: vi.spyOn(Storage.prototype, 'getItem'),
      set: vi.spyOn(Storage.prototype, 'setItem'),
      remove: vi.spyOn(Storage.prototype, 'removeItem'),
    };
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));

    await act(async () => result.current.connect());

    expect(mocks.getAuth).not.toHaveBeenCalled();
    expect(mocks.createConnection).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('The Home Assistant connection is unavailable.');
    for (const spy of Object.values(storage)) {
      expect(spy.mock.calls.filter((call) => call[0] === HASS_TOKENS_KEY)).toEqual([]);
    }
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
  });

  it('is not needed for a pasted token, which still connects inside a frame', async () => {
    insideFrame();
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'pasted' }));

    await act(async () => result.current.connect());

    expect(mocks.getAuth).not.toHaveBeenCalled();
    expect(mocks.createLongLivedTokenAuth).toHaveBeenCalledWith('https://ha.example.test', 'pasted');
    expect(result.current.status).toBe('connected');
  });

  it('is what a page of its own connects with, as before', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));

    await act(async () => result.current.connect());

    expect(mocks.getAuth).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('connected');
  });

  it('is forgotten when the connection built from it is refused for good', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));
    await act(async () => result.current.connect());

    act(() => mocks.emit('reconnect-error', 2));

    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBeNull();
  });

  it('is forgotten when Home Assistant refuses it at the first connection', async () => {
    mocks.createConnection.mockRejectedValueOnce(2);
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));

    await act(async () => result.current.connect());

    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBeNull();
  });

  it('outlives a pasted token that stopped working', async () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'pasted' }));
    await act(async () => result.current.connect());

    act(() => mocks.emit('reconnect-error', 2));

    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
  });

  it('outlives a pasted token Home Assistant refuses at the first connection', async () => {
    mocks.createConnection.mockRejectedValueOnce(2);
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'pasted' }));

    await act(async () => result.current.connect());

    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
  });

  it('outlives everything that goes wrong inside a frame', async () => {
    insideFrame();
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'pasted' }));
    await act(async () => result.current.connect());

    act(() => mocks.emit('reconnect-error', 2));
    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);

    mocks.createConnection.mockRejectedValueOnce(2);
    await act(async () => result.current.connect());
    expect(result.current.status).toBe('reauth_required');
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
  });
});
