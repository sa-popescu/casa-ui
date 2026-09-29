import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTvChannels, loadTvGuide, resolveTvStream, TV_CHANNELS_TIMEOUT_MS, TvRequestError } from './tvApi';
import type { TvConfig } from './tvModel';

// A made-up token: the real one never appears in the code base.
const TOKEN = 'fake-Token_42';
const CONFIG: TvConfig = { baseUrl: 'https://tv.example.test', token: TOKEN, favourites: [] };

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
  // Nothing this module prints may carry the token.
  expect(JSON.stringify(consoleCalls.map((args) => args.map(String)))).not.toContain(TOKEN);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('channel list', () => {
  it('asks the service with the token and reads the channels', async () => {
    fetchMock.mockResolvedValue(jsonResponse([{ slug: 'digi24', name: 'Digi 24', img: '' }]));
    await expect(loadTvChannels(CONFIG)).resolves.toEqual({
      status: 'ready',
      channels: [{ slug: 'digi24', name: 'Digi 24', logo: null }],
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).searchParams.get('token')).toBe(TOKEN);
    expect(init.credentials).toBe('omit');
  });

  it('says "not at home" when nobody answers', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(loadTvChannels(CONFIG)).resolves.toEqual({ status: 'unreachable' });
  });

  it('gives up after a short timeout, as away from home', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const result = loadTvChannels(CONFIG);
    await vi.advanceTimersByTimeAsync(TV_CHANNELS_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ status: 'unreachable' });
  });

  it('tells a refused token from a failing service', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Access denied', { status: 403 }));
    await expect(loadTvChannels(CONFIG)).resolves.toEqual({ status: 'unauthorized' });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(loadTvChannels(CONFIG)).resolves.toEqual({ status: 'error' });
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(loadTvChannels(CONFIG)).resolves.toEqual({ status: 'error' });
  });
});

describe('guide', () => {
  it('is best effort', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(loadTvGuide(CONFIG)).resolves.toBeNull();
  });
});

describe('stream', () => {
  it('returns the manifest and licence without the token', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ stream: 'http://tv.example.test/mpd/digi24', drm: 'http://tv.example.test/drm/digi24' }),
    );
    const stream = await resolveTvStream(CONFIG, 'digi24');
    expect(stream).toEqual({
      manifestUrl: 'https://tv.example.test/mpd/digi24',
      licenseUrl: 'https://tv.example.test/drm/digi24',
    });
    expect(JSON.stringify(stream)).not.toContain(TOKEN);
  });

  it('fails with messages that name the address but not the token', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'upstream' }, 500));
    const failure = await resolveTvStream(CONFIG, 'digi24').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TvRequestError);
    expect((failure as TvRequestError).failure).toBe('error');
    expect((failure as Error).message).toContain('/stream/digi24');
    expect((failure as Error).message).not.toContain(TOKEN);

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const unreachable = await resolveTvStream(CONFIG, 'digi24').catch((error: unknown) => error);
    expect((unreachable as TvRequestError).failure).toBe('unreachable');
    expect(String(unreachable)).not.toContain(TOKEN);
  });
});
