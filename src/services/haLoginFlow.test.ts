import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HASS_TOKENS_KEY, SESSION_CLEARED_EVENT, clearHassAuthTokensStorage } from './haLive';
import {
  LoginFlowError,
  appClientId,
  fetchLoginProviders,
  hasAppSession,
  readFields,
  startLoginFlow,
  submitLoginStep,
} from './haLoginFlow';

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const PROVIDER = { type: 'homeassistant', id: null, name: 'Home Assistant Local' };

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/casaui_app/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe("the installed app's own sign-in", () => {
  it('identifies itself by the page address, as Home Assistant expects of a client', () => {
    expect(appClientId('https://casaui.bluemouse.cc')).toBe('https://casaui.bluemouse.cc/');
  });

  it('reads the providers in the old and the new shape', async () => {
    const old = vi.fn(async () => answer(200, [PROVIDER]));
    const wrapped = vi.fn(async () => answer(200, { providers: [PROVIDER], preselect_remember_me: true }));

    expect(await fetchLoginProviders(old as unknown as typeof fetch)).toEqual([PROVIDER]);
    expect(await fetchLoginProviders(wrapped as unknown as typeof fetch)).toEqual([PROVIDER]);
  });

  it('starts a flow for this address and reads the fields it asks for', async () => {
    const fetcher = vi.fn(async () =>
      answer(200, {
        type: 'form',
        flow_id: 'f1',
        step_id: 'init',
        data_schema: [
          { name: 'username', type: 'string', required: true },
          { name: 'password', type: 'string', required: true },
        ],
        errors: {},
      }),
    );

    const step = await startLoginFlow(PROVIDER, fetcher as unknown as typeof fetch);

    expect(step).toEqual({
      kind: 'form',
      flowId: 'f1',
      stepId: 'init',
      fields: [
        { name: 'username', type: 'string', required: true, options: [] },
        { name: 'password', type: 'string', required: true, options: [] },
      ],
      error: null,
    });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/auth/login_flow');
    expect(JSON.parse(String(init.body))).toEqual({
      client_id: `${window.location.origin}/`,
      handler: ['homeassistant', null],
      redirect_uri: `${window.location.origin}/casaui_app/`,
      type: 'authorize',
    });
  });

  it('says why a step was refused, and passes on the code step', async () => {
    const wrong = vi.fn(async () =>
      answer(200, { type: 'form', flow_id: 'f1', step_id: 'init', data_schema: [], errors: { base: 'invalid_auth' } }),
    );
    const mfa = vi.fn(async () =>
      answer(200, {
        type: 'form',
        flow_id: 'f1',
        step_id: 'mfa',
        data_schema: [{ name: 'code', type: 'string', required: true }],
        errors: {},
      }),
    );

    expect(await submitLoginStep('f1', { username: 'a', password: 'b' }, wrong as unknown as typeof fetch)).toMatchObject({
      kind: 'form',
      error: 'invalid_auth',
    });
    expect(await submitLoginStep('f1', { username: 'a', password: 'b' }, mfa as unknown as typeof fetch)).toMatchObject({
      kind: 'form',
      stepId: 'mfa',
      fields: [{ name: 'code' }],
    });
  });

  it('turns the last step into a session stored for this address', async () => {
    const step = vi.fn(async () => answer(200, { type: 'create_entry', result: 'auth-code' }));
    const token = vi.fn(async () =>
      answer(200, { access_token: 'A', refresh_token: 'R', expires_in: 1800, token_type: 'Bearer' }),
    );
    vi.stubGlobal('fetch', token);

    expect(await submitLoginStep('f1', { code: '123456' }, step as unknown as typeof fetch)).toEqual({ kind: 'done' });

    const [url, init] = token.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${window.location.origin}/auth/token`);
    expect(String(init.body)).toContain('code=auth-code');
    const stored = JSON.parse(window.localStorage.getItem(HASS_TOKENS_KEY) ?? '{}');
    expect(stored).toMatchObject({
      hassUrl: window.location.origin,
      clientId: `${window.location.origin}/`,
      access_token: 'A',
      refresh_token: 'R',
    });
    expect(await hasAppSession()).toBe(true);
  });

  it('has no session for a session of another server', async () => {
    window.localStorage.setItem(
      HASS_TOKENS_KEY,
      JSON.stringify({
        hassUrl: 'https://elsewhere.example',
        clientId: 'https://elsewhere.example/',
        access_token: 'A',
        refresh_token: 'R',
        expires_in: 1800,
        expires: Date.now() + 1_800_000,
      }),
    );
    expect(await hasAppSession()).toBe(false);
  });

  it('words a ban and an unreachable house apart', async () => {
    const banned = vi.fn(async () => answer(403, { message: 'Banned' }));
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(startLoginFlow(PROVIDER, banned as unknown as typeof fetch)).rejects.toMatchObject({ code: 'banned' });
    await expect(startLoginFlow(PROVIDER, offline as unknown as typeof fetch)).rejects.toBeInstanceOf(LoginFlowError);
  });

  it('announces a session that goes away', () => {
    const listener = vi.fn();
    window.addEventListener(SESSION_CLEARED_EVENT, listener);
    clearHassAuthTokensStorage();
    window.removeEventListener(SESSION_CLEARED_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reads select options in either shape Home Assistant sends', () => {
    expect(
      readFields([
        { name: 'multi_factor_auth_module', type: 'select', options: [['totp', 'Authenticator app']] },
        { name: 'user', options: { u1: 'Andrei' } },
      ]),
    ).toEqual([
      { name: 'multi_factor_auth_module', type: 'select', required: false, options: [['totp', 'Authenticator app']] },
      { name: 'user', type: 'select', required: false, options: [['u1', 'Andrei']] },
    ]);
  });
});
