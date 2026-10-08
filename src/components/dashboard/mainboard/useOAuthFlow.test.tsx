import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HASS_TOKENS_KEY } from '../../../services/haLive';
import { at } from '../../../test/must';
import { useOAuthFlow } from './useOAuthFlow';

const OAUTH_STATE_KEY = 'ha.dashboard.oauth.state';
const STORED_SERVER = 'https://ha.example.test';
// What an earlier sign-in left in storage. The values are made up.
const STORED_SESSION = JSON.stringify({
  hassUrl: STORED_SERVER,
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

type FlowProps = Parameters<typeof useOAuthFlow>[0];

function renderFlow(overrides: Partial<FlowProps> = {}) {
  const props: FlowProps = {
    canUseBrowserRouteNavigation: true,
    haStatus: 'disconnected',
    haUrl: STORED_SERVER,
    setHaUrl: vi.fn(),
    haToken: '',
    setHaToken: vi.fn(),
    setHaRememberToken: vi.fn(),
    connectHa: vi.fn(),
    disconnectHa: vi.fn(),
    ...overrides,
  };
  const hook = renderHook(() => useOAuthFlow(props), {
    wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>,
  });
  return { ...hook, props };
}

// Lets the effects that read storage asynchronously finish.
const settle = () => act(async () => undefined);

// Every read, write and removal of the stored session, by anyone.
function watchStoredSession() {
  const spies = [
    vi.spyOn(Storage.prototype, 'getItem'),
    vi.spyOn(Storage.prototype, 'setItem'),
    vi.spyOn(Storage.prototype, 'removeItem'),
  ];
  return () => spies.flatMap((spy) => spy.mock.calls.filter((call) => call[0] === HASS_TOKENS_KEY));
}

// The address Home Assistant sends the browser back to after a sign-in, with
// the state this page is waiting for.
function arriveFromSignIn() {
  const state = JSON.stringify({
    nonce: 'a-nonce-of-sixteen-characters',
    hassUrl: STORED_SERVER,
    returnTo: '/home',
    issuedAt: Date.now(),
  });
  window.sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const address = `/?ha_oauth_callback=1&code=one-time-code&state=${encodeURIComponent(state)}`;
  window.history.replaceState(null, '', address);
  return { state, address };
}

// Home Assistant's token endpoint, which never answers: the tests only ask
// whether it was called.
function tokenEndpoint() {
  const fetchMock = vi.fn((_address: string, _init?: RequestInit) => new Promise<Response>(() => undefined));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.localStorage.setItem(HASS_TOKENS_KEY, STORED_SESSION);
});

afterEach(() => {
  cleanup();
  if (originalParent) {
    Object.defineProperty(window, 'parent', originalParent);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('a session stored by an earlier sign-in', () => {
  it('connects a page of its own once the address is that server', async () => {
    const { props } = renderFlow();
    await settle();

    expect(props.connectHa).toHaveBeenCalledTimes(1);
    expect(props.setHaUrl).not.toHaveBeenCalled();
  });

  it('points a page of its own at its server first', async () => {
    const { props } = renderFlow({ haUrl: 'https://elsewhere.example.test' });
    await settle();

    expect(props.setHaUrl).toHaveBeenCalledWith(STORED_SERVER);
    expect(props.connectHa).not.toHaveBeenCalled();
  });

  it('is neither read nor connected with inside a frame', async () => {
    insideFrame();
    const touches = watchStoredSession();

    const { props } = renderFlow({ haUrl: 'https://elsewhere.example.test' });
    await settle();

    expect(props.connectHa).not.toHaveBeenCalled();
    expect(props.setHaUrl).not.toHaveBeenCalled();
    expect(touches()).toEqual([]);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
  });

  it('is left alone inside a frame when the address already is that server', async () => {
    insideFrame();

    const { props } = renderFlow();
    await settle();

    expect(props.connectHa).not.toHaveBeenCalled();
  });
});

describe('the way back from a sign-in', () => {
  it('exchanges the code on a page of its own', async () => {
    const fetchMock = tokenEndpoint();
    arriveFromSignIn();

    renderFlow({ haStatus: 'connecting' });
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(at(fetchMock.mock.calls, 0)[0]).toBe(`${STORED_SERVER}/auth/token`);
  });

  it('is not finished inside a frame: no token is asked for and nothing is stored', async () => {
    insideFrame();
    const fetchMock = tokenEndpoint();
    const { state, address } = arriveFromSignIn();
    const touches = watchStoredSession();

    const { result } = renderFlow({ haStatus: 'connecting' });
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(touches()).toEqual([]);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
    // The address and the waiting state are not this frame's to tidy up.
    expect(window.sessionStorage.getItem(OAUTH_STATE_KEY)).toBe(state);
    expect(`${window.location.pathname}${window.location.search}`).toBe(address);
    expect(result.current.oauthFlowError).toBeNull();
    expect(result.current.isOAuthFlowBusy).toBe(false);
  });
});

describe('starting a sign-in', () => {
  it('does nothing inside a frame', async () => {
    insideFrame();
    const { result } = renderFlow({ haStatus: 'error' });

    await act(async () => result.current.startHomeAssistantOAuth());

    // A sign-in that starts leaves its state here before it leaves the page.
    expect(window.sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(window.location.pathname).toBe('/');
  });
});

describe('"log in again" on the connection banner', () => {
  it('forgets the session and the pasted token on a page of its own', () => {
    window.sessionStorage.setItem(OAUTH_STATE_KEY, 'waiting');
    const { result, props } = renderFlow({ haStatus: 'reauth_required' });

    act(() => result.current.returnToHomeAssistantConnection());

    expect(props.disconnectHa).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(props.setHaToken).toHaveBeenCalledWith('');
    expect(props.setHaRememberToken).toHaveBeenCalledWith(false);
    expect(props.connectHa).not.toHaveBeenCalled();
  });

  it('tries the connection again inside a frame, and forgets nothing', () => {
    insideFrame();
    window.sessionStorage.setItem(OAUTH_STATE_KEY, 'waiting');
    const touches = watchStoredSession();
    const { result, props } = renderFlow({ haStatus: 'error' });

    act(() => result.current.returnToHomeAssistantConnection());

    expect(props.connectHa).toHaveBeenCalledTimes(1);
    expect(props.disconnectHa).not.toHaveBeenCalled();
    expect(props.setHaToken).not.toHaveBeenCalled();
    expect(props.setHaRememberToken).not.toHaveBeenCalled();
    expect(touches()).toEqual([]);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
    expect(window.sessionStorage.getItem(OAUTH_STATE_KEY)).toBe('waiting');
  });
});
