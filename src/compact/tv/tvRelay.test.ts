import { describe, expect, it, vi } from 'vitest';
import { createTvRelay, TV_SESSION_COMMAND, TV_SESSION_RENEW_MARGIN_MS } from './tvRelay';

const SESSION_A = `${'aaaaa'.repeat(8)}AAA`;
const SESSION_B = `${'bbbbb'.repeat(8)}BBB`;
const HOUR = 3_600_000;

function setup(options: { connected?: boolean; now?: number } = {}) {
  let now = options.now ?? 1_000 * HOUR;
  let connected = options.connected ?? true;
  const answers: unknown[] = [];
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    void message;
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  const relay = createTvRelay({ callApi: () => callApi, isConnected: () => connected, now: () => now });
  return {
    relay,
    callApi,
    answer: (...values: unknown[]) => answers.push(...values),
    offered: (session: string, expiresInMs = 12 * HOUR) => ({
      available: true,
      prefix: `/api/casaui/tv/${session}`,
      expires_at: Math.floor((now + expiresInMs) / 1000),
    }),
    advance: (ms: number) => {
      now += ms;
    },
    setConnected: (value: boolean) => {
      connected = value;
    },
  };
}

describe('TV relay session', () => {
  it('asks Home Assistant once and reuses the session while it has time left', async () => {
    const { relay, callApi, answer, offered } = setup();
    answer(offered(SESSION_A));
    const first = await relay.session();
    expect(first).toMatchObject({ status: 'available', session: { prefix: `/api/casaui/tv/${SESSION_A}` } });
    await relay.session();
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(callApi).toHaveBeenCalledWith({ type: TV_SESSION_COMMAND }, { reportError: false, throwOnError: true });
  });

  it('shares one question between requests arriving together', async () => {
    const { relay, callApi, answer, offered } = setup();
    answer(offered(SESSION_A));
    const states = await Promise.all([relay.session(), relay.session(), relay.session({ fresh: true })]);
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(new Set(states.map((state) => JSON.stringify(state))).size).toBe(1);
  });

  it('renews the session it holds when it is due, and when asked for a fresh one', async () => {
    const { relay, callApi, answer, offered, advance } = setup();
    answer(offered(SESSION_A));
    await relay.session();
    advance(12 * HOUR - TV_SESSION_RENEW_MARGIN_MS + 1);
    answer(offered(SESSION_A));
    await relay.session();
    expect(callApi).toHaveBeenLastCalledWith(
      { type: TV_SESSION_COMMAND, session: SESSION_A },
      { reportError: false, throwOnError: true },
    );
    answer(offered(SESSION_B));
    const fresh = await relay.session({ fresh: true });
    expect(callApi).toHaveBeenCalledTimes(3);
    expect(fresh).toMatchObject({ session: { prefix: `/api/casaui/tv/${SESSION_B}` } });
  });

  it('says why there is no TV, and forgets the session', async () => {
    const { relay, callApi, answer, offered } = setup();
    answer(offered(SESSION_A), { available: false, reason: 'stopped' });
    await relay.session();
    await expect(relay.session({ fresh: true })).resolves.toEqual({ status: 'stopped' });
    answer({ available: false, reason: 'not_installed' });
    await expect(relay.session()).resolves.toEqual({ status: 'not_installed' });
    // Nothing held: the last question was a new session, not a renewal.
    expect(callApi).toHaveBeenLastCalledWith({ type: TV_SESSION_COMMAND }, expect.anything());
  });

  it('does not ask while Home Assistant is offline', async () => {
    const { relay, callApi } = setup({ connected: false });
    await expect(relay.session()).resolves.toEqual({ status: 'offline' });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('reports an older integration or a refusing bridge as an error', async () => {
    const { relay, answer, setConnected } = setup();
    answer(new Error('Unknown command.'));
    await expect(relay.session()).resolves.toEqual({ status: 'error' });
    answer({ available: true, prefix: 'https://evil.example.test/x', expires_at: 1 });
    await expect(relay.session()).resolves.toEqual({ status: 'error' });
    answer(null);
    await expect(relay.session()).resolves.toEqual({ status: 'error' });
    // Failing because the connection dropped meanwhile is being offline.
    answer(new Error('Connection lost'));
    const pending = relay.session();
    setConnected(false);
    await expect(pending).resolves.toEqual({ status: 'offline' });
  });
});
