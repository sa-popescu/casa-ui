import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at } from '../../test/must';
import { forgetTvDeviceSupport } from './tvDeviceSupport';
import { TvPlayerSheet } from './TvPlayerSheet';
import type { TvRelay } from './tvRelay';

// Shaka itself needs a real browser (MediaSource, EME); a stand-in records
// what the player asks of it.
const fakes = vi.hoisted(() => {
  type Listener = (event: { type: string; detail?: unknown }) => void;
  type RequestFilter = (type: number, request: { uris: string[] }) => void;
  class FakePlayer {
    static instances: FakePlayer[] = [];
    static isBrowserSupported = () => true;
    // What the next load() rejects with, as Shaka does for a failed start.
    static loadError: unknown = null;
    // The same, for DASH manifests only.
    static dashError: unknown = null;
    listeners = new Map<string, Set<Listener>>();
    filters: RequestFilter[] = [];
    attach = vi.fn(async () => undefined);
    configure = vi.fn();
    unload = vi.fn(async () => undefined);
    load = vi.fn(async (_url: string, _start: null, mime: string) => {
      if (FakePlayer.loadError) throw FakePlayer.loadError;
      if (FakePlayer.dashError && mime === 'application/dash+xml') throw FakePlayer.dashError;
    });
    destroy = vi.fn(async () => undefined);
    constructor() {
      FakePlayer.instances.push(this);
    }
    getNetworkingEngine() {
      return { registerRequestFilter: (filter: RequestFilter) => this.filters.push(filter) };
    }
    addEventListener(type: string, listener: Listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)?.add(listener);
    }
    removeEventListener(type: string, listener: Listener) {
      this.listeners.get(type)?.delete(listener);
    }
    emit(type: string, detail: unknown) {
      for (const listener of this.listeners.get(type) ?? []) listener({ type, detail });
    }
  }
  return { FakePlayer };
});

vi.mock('./shakaLoader', () => ({
  loadShaka: async () => ({ Player: fakes.FakePlayer, polyfill: { installAll: () => undefined } }),
}));

// A made-up relay session: 43 URL-safe characters, as the relay hands out.
const SESSION = `${'sssss'.repeat(8)}SSS`;
const PREFIX = `/api/casaui/tv/${SESSION}`;
// Its media id, which reaches the clear HLS streams only.
const MEDIA_PREFIX = `/api/casaui/tv/${'mmmmm'.repeat(8)}MMM`;
const RELAY: TvRelay = {
  session: async () => ({
    status: 'available',
    session: { prefix: PREFIX, mediaPrefix: MEDIA_PREFIX, expiresAt: Date.now() + 3_600_000 },
  }),
};
const CHANNEL = { slug: 'digi24', name: 'Digi 24', logo: null };
// Digi 24 also has an official clear stream (the add-on's /hls/ proxy).
const CLEAR_CHANNEL = { ...CHANNEL, clear: true as const };
const PROTECTED_CHANNEL = { slug: 'digisport1', name: 'Digi Sport 1', logo: null };
// As the relay answers it, and as the player uses it: on the media prefix.
const CLEAR_STREAM = `${PREFIX}/hls/digi24/index.m3u8`;
const CLEAR_MEDIA_URL = `${MEDIA_PREFIX}/hls/digi24/index.m3u8`;
const NOTHING_ON = { now: null, next: null, progress: null };

let play: ReturnType<typeof vi.fn>;

/**
 * The browser the player runs in: with or without Widevine (what
 * requestMediaKeySystemAccess answers), an HLS player of its own
 * (canPlayType), and Media Source Extensions.
 */
function browser({ widevine, nativeHls = false, mediaSource = false }: { widevine: boolean; nativeHls?: boolean; mediaSource?: boolean }) {
  forgetTvDeviceSupport();
  Object.defineProperty(navigator, 'requestMediaKeySystemAccess', {
    configurable: true,
    value: vi.fn(async () => {
      if (!widevine) throw new DOMException('Unsupported keySystem', 'NotSupportedError');
      return {};
    }),
  });
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) =>
    nativeHls && type === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
  );
  if (mediaSource) vi.stubGlobal('MediaSource', class {});
}

function answerStream(body: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
}

function renderPlayer(overrides: Partial<Parameters<typeof TvPlayerSheet>[0]> = {}) {
  const props = {
    channel: CHANNEL,
    relay: RELAY,
    onAir: NOTHING_ON,
    canStep: true,
    onStep: vi.fn(),
    onClose: vi.fn(),
    onStarted: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<TvPlayerSheet {...props} />) };
}

const currentPlayer = () => at(fakes.FakePlayer.instances, -1);

beforeEach(() => {
  fakes.FakePlayer.instances.length = 0;
  fakes.FakePlayer.loadError = null;
  fakes.FakePlayer.dashError = null;
  // A browser with Widevine, unless a case says otherwise.
  browser({ widevine: true });
  play =vi.fn(async () => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as () => Promise<void>);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(document.body.innerHTML).not.toContain(SESSION);
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'requestMediaKeySystemAccess');
  forgetTvDeviceSupport();
});

describe('TvPlayerSheet', () => {
  it('plays the channel through Shaka from the relay, with the add-on panel settings', async () => {
    const { props, unmount } = renderPlayer();
    expect(screen.getByRole('dialog', { name: 'Digi 24' })).toBeTruthy();

    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const player = currentPlayer();
    const origin = window.location.origin;
    expect(player.load).toHaveBeenCalledWith(`${origin}${PREFIX}/mpd/digi24`, null, 'application/dash+xml');
    const [baseConfiguration] = player.configure.mock.calls[0] as [Record<string, unknown>];
    expect(baseConfiguration).toHaveProperty('streaming.bufferingGoal', 30);
    expect(player.configure).toHaveBeenCalledWith({
      drm: {
        servers: { 'com.widevine.alpha': `${origin}${PREFIX}/drm/digi24` },
        advanced: { 'com.widevine.alpha': { videoRobustness: [''], audioRobustness: [''] } },
      },
    });

    // Every request goes to the relay on this origin as it is: nothing is added to it.
    expect(player.filters).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();

    unmount();
    expect(player.destroy).toHaveBeenCalled();
  });

  it('asks for a tap when the browser blocks autoplay', async () => {
    play.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
    const { props } = renderPlayer();
    const tap = await screen.findByRole('button', { name: 'Tap to play' });
    expect(props.onStarted).not.toHaveBeenCalled();
    fireEvent.click(tap);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tap to play' })).toBeNull());
    expect(props.onStarted).toHaveBeenCalled();
  });

  it('recovers from a dropped stream on its own, then hands over to the viewer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPlayer();
    await waitFor(() => expect(currentPlayer().load).toHaveBeenCalledTimes(1));
    const player = currentPlayer();

    for (let attempt = 2; attempt <= 4; attempt += 1) {
      act(() => player.emit('error', { code: 1001, category: 1, severity: 2 }));
      expect(screen.getByText('The signal dropped, reconnecting…')).toBeTruthy();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      await waitFor(() => expect(player.load).toHaveBeenCalledTimes(attempt));
    }

    act(() => player.emit('error', { code: 1001, category: 1, severity: 2 }));
    expect(screen.getByText('Playback stopped. Try again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(player.load).toHaveBeenCalledTimes(5));
  });

  it('says plainly when the device cannot play protected channels, without retrying', async () => {
    fakes.FakePlayer.loadError = { code: 6001, category: 6, severity: 2 };
    const { props } = renderPlayer();
    expect(
      await screen.findByText('This device or browser cannot play protected channels (Widevine).'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(currentPlayer().load).toHaveBeenCalledTimes(1);
    expect(props.onStarted).not.toHaveBeenCalled();
  });

  it('says the add-on stopped without retrying on its own, and tries again on request', async () => {
    let state: Awaited<ReturnType<TvRelay['session']>> = { status: 'stopped' };
    const relay: TvRelay = { session: async () => state };
    const { props } = renderPlayer({ relay });
    expect(
      await screen.findByText('The DigiTV add-on is stopped. Start it in Home Assistant, then try again.'),
    ).toBeTruthy();
    expect(fakes.FakePlayer.instances).toHaveLength(0);

    state = { status: 'available', session: { prefix: PREFIX, expiresAt: Date.now() + 3_600_000 } };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    expect(currentPlayer().load).toHaveBeenCalledTimes(1);
  });

  it('plays a clear channel in the browser’s own player on an iPhone, without Shaka', async () => {
    browser({ widevine: false, nativeHls: true, mediaSource: true });
    answerStream({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24`, clear: CLEAR_STREAM });
    const { props, container } = renderPlayer({ channel: CLEAR_CHANNEL });

    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const video = container.ownerDocument.querySelector('video');
    expect(video?.getAttribute('src')).toBe(`${window.location.origin}${CLEAR_MEDIA_URL}`);
    expect(video?.hasAttribute('playsinline')).toBe(true);
    expect(fakes.FakePlayer.instances).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reloads the native stream after a network error, like Shaka’s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    browser({ widevine: false, nativeHls: true });
    answerStream({ stream: null, drm: null, clear: CLEAR_STREAM });
    const { props } = renderPlayer({ channel: CLEAR_CHANNEL });
    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const video = document.querySelector('video') as HTMLVideoElement;

    Object.defineProperty(video, 'error', { configurable: true, value: { code: 2 } });
    act(() => {
      video.dispatchEvent(new Event('error'));
    });
    expect(screen.getByText('The signal dropped, reconnecting…')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    expect(video.getAttribute('src')).toBe(`${window.location.origin}${CLEAR_MEDIA_URL}`);
  });

  it('plays a clear channel through Shaka where the browser has no HLS player of its own', async () => {
    browser({ widevine: false, nativeHls: false, mediaSource: true });
    answerStream({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24`, clear: CLEAR_STREAM });
    const { props } = renderPlayer({ channel: CLEAR_CHANNEL });

    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const player = currentPlayer();
    expect(player.load).toHaveBeenCalledTimes(1);
    expect(player.load).toHaveBeenCalledWith(`${window.location.origin}${CLEAR_MEDIA_URL}`, null, 'application/x-mpegurl');
    expect(player.configure).toHaveBeenCalledWith({ drm: { servers: {}, advanced: {} } });
  });

  it('says a protected channel does not play here, without asking the relay or retrying', async () => {
    browser({ widevine: false, nativeHls: true });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { props } = renderPlayer({ channel: PROTECTED_CHANNEL });

    expect(
      await screen.findByText('This channel is protected and cannot play on this device. Only the free channels play here.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(props.onStarted).not.toHaveBeenCalled();
  });

  it('keeps DASH first where Widevine works, and falls back to the clear stream when it fails', async () => {
    browser({ widevine: true, mediaSource: true });
    answerStream({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24`, clear: CLEAR_STREAM });
    fakes.FakePlayer.dashError = { code: 6001, category: 6, severity: 2 };
    const { props } = renderPlayer({ channel: CLEAR_CHANNEL });

    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const player = currentPlayer();
    const origin = window.location.origin;
    expect(player.load.mock.calls.map(([url, , mime]) => [url, mime])).toEqual([
      [`${origin}${PREFIX}/mpd/digi24`, 'application/dash+xml'],
      [`${origin}${CLEAR_MEDIA_URL}`, 'application/x-mpegurl'],
    ]);
    // One Shaka player for both.
    expect(fakes.FakePlayer.instances).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes on Escape and switches channel with the arrow keys', async () => {
    const { props } = renderPlayer();
    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(props.onStep).toHaveBeenCalledWith(1);
    fireEvent.keyDown(document, { key: 'PageUp' });
    expect(props.onStep).toHaveBeenCalledWith(-1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
  });
});
