import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at } from '../../test/must';
import { loadTvChannels, loadTvGuide, resolveTvStream, TV_CHANNELS_TIMEOUT_MS, TvRequestError } from './tvApi';
import type { TvRelay, TvRelayState } from './tvRelay';

// Made-up session ids: 43 URL-safe characters, as the relay hands out.
const SESSION_A = `${'aaaaa'.repeat(8)}AAA`;
const SESSION_B = `${'bbbbb'.repeat(8)}BBB`;
const PREFIX_A = `/api/casaui/tv/${SESSION_A}`;
const PREFIX_B = `/api/casaui/tv/${SESSION_B}`;
const available = (prefix: string): TvRelayState => ({ status: 'available', session: { prefix, expiresAt: Date.now() + 3_600_000 } });

// A relay that answers the given states in turn, repeating the last one.
function fakeRelay(...states: TvRelayState[]) {
  const session = vi.fn(async (_options?: { fresh?: boolean }) => (states.length > 1 ? states.shift() : states[0]) as TvRelayState);
  return { relay: { session } satisfies TvRelay, session };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
const consoleCalls: unknown[][] = [];

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  consoleCalls.length = 0;
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleCalls.push(args);
    });
  }
});

afterEach(() => {
  // Nothing this module prints may carry a session id.
  const printed = JSON.stringify(consoleCalls.map((args) => args.map(String)));
  expect(printed).not.toContain(SESSION_A);
  expect(printed).not.toContain(SESSION_B);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('channel list', () => {
  it('asks the relay under the session prefix and reads the channels', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockResolvedValue(jsonResponse([{ slug: 'digi24', name: 'Digi 24', img: '' }]));
    await expect(loadTvChannels(relay)).resolves.toEqual({
      status: 'ready',
      channels: [{ slug: 'digi24', name: 'Digi 24', logo: null }],
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${PREFIX_A}/channels`);
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-store');
  });

  it('asks for a new session once when the relay no longer knows this one', async () => {
    const { relay, session } = fakeRelay(available(PREFIX_A), available(PREFIX_B));
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: 'Unknown or expired TV session.' }, 403))
      .mockResolvedValueOnce(jsonResponse([{ slug: 'tvr1', name: 'TVR 1', img: '' }]));
    await expect(loadTvChannels(relay)).resolves.toMatchObject({ status: 'ready' });
    expect(session.mock.calls.map(([options]) => options?.fresh ?? false)).toEqual([false, true]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${PREFIX_A}/channels`, `${PREFIX_B}/channels`]);
  });

  it('gives up after a second refusal', async () => {
    const { relay } = fakeRelay(available(PREFIX_A), available(PREFIX_B));
    fetchMock.mockImplementation(async () => jsonResponse({ message: 'no' }, 403));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'error' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says why there is no TV without asking the relay', async () => {
    for (const status of ['not_installed', 'stopped', 'unreachable', 'offline', 'error'] as const) {
      const { relay } = fakeRelay({ status });
      await expect(loadTvChannels(relay)).resolves.toEqual({ status });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the reason from the relay own errors', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x', reason: 'stopped' }, 503));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'stopped' });
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x', reason: 'not_installed' }, 503));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'not_installed' });
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x', reason: 'unreachable' }, 502));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'unreachable' });
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x' }, 504));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'unreachable' });
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'The TV add-on refused the relay.' }, 502));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'error' });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'error' });
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'error' });
  });

  it('treats Home Assistant not answering as offline', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(loadTvChannels(relay)).resolves.toEqual({ status: 'offline' });
  });

  it('treats a relay that takes too long as the add-on not answering', async () => {
    vi.useFakeTimers();
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const result = loadTvChannels(relay);
    await vi.advanceTimersByTimeAsync(TV_CHANNELS_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ status: 'unreachable' });
  });
});

describe('guide', () => {
  it('is best effort', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(loadTvGuide(relay)).resolves.toBeNull();
    expect(at(fetchMock.mock.calls, 0)[0]).toBe(`${PREFIX_A}/now`);
  });
});

describe('stream', () => {
  it('returns absolute manifest and licence links on this origin', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockResolvedValue(
      jsonResponse({
        stream: `${PREFIX_A}/mpd/digi24`,
        drm: `${PREFIX_A}/drm/digi24`,
        clear: `${PREFIX_A}/hls/digi24/index.m3u8`,
      }),
    );
    await expect(resolveTvStream(relay, 'digi24')).resolves.toEqual({
      manifestUrl: `${window.location.origin}${PREFIX_A}/mpd/digi24`,
      licenseUrl: `${window.location.origin}${PREFIX_A}/drm/digi24`,
      clearUrl: `${window.location.origin}${PREFIX_A}/hls/digi24/index.m3u8`,
    });
    expect(at(fetchMock.mock.calls, 0)[0]).toBe(`${PREFIX_A}/stream/digi24`);
  });

  it('puts the clear stream on the media prefix, keeping the session out of it', async () => {
    const MEDIA_PREFIX = `/api/casaui/tv/${'mmmmm'.repeat(8)}MMM`;
    const relay: TvRelay = {
      session: async () => ({
        status: 'available',
        session: { prefix: PREFIX_A, mediaPrefix: MEDIA_PREFIX, expiresAt: Date.now() + 3_600_000 },
      }),
    };
    fetchMock.mockResolvedValue(jsonResponse({ stream: null, drm: null, clear: `${PREFIX_A}/hls/tvr1/index.m3u8` }));
    const stream = await resolveTvStream(relay, 'tvr1');
    expect(stream).toEqual({
      manifestUrl: null,
      licenseUrl: null,
      clearUrl: `${window.location.origin}${MEDIA_PREFIX}/hls/tvr1/index.m3u8`,
    });
    expect(stream.clearUrl).not.toContain(SESSION_A);
  });

  it('follows the new session when the old one was refused', async () => {
    const { relay } = fakeRelay(available(PREFIX_A), available(PREFIX_B));
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 403))
      .mockResolvedValueOnce(jsonResponse({ stream: `${PREFIX_B}/mpd/digi24`, drm: null }));
    await expect(resolveTvStream(relay, 'digi24')).resolves.toEqual({
      manifestUrl: `${window.location.origin}${PREFIX_B}/mpd/digi24`,
      licenseUrl: null,
      clearUrl: null,
    });
  });

  it('fails with messages that name the path but not the session', async () => {
    const { relay } = fakeRelay(available(PREFIX_A));
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x' }, 500));
    const failure = await resolveTvStream(relay, 'digi24').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TvRequestError);
    expect((failure as TvRequestError).failure).toBe('error');
    expect((failure as Error).message).toContain('/stream/digi24');
    expect((failure as Error).message).not.toContain(SESSION_A);

    // A link that leaves the session is not a stream.
    fetchMock.mockResolvedValueOnce(jsonResponse({ stream: 'https://evil.example.test/mpd/digi24', drm: null }));
    const escaped = await resolveTvStream(relay, 'digi24').catch((error: unknown) => error);
    expect((escaped as TvRequestError).failure).toBe('error');
    expect(String(escaped)).not.toContain(SESSION_A);
  });
});
