import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TvPlayerSheet } from './TvPlayerSheet';
import type { TvConfig } from './tvModel';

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
    listeners = new Map<string, Set<Listener>>();
    filters: RequestFilter[] = [];
    attach = vi.fn(async () => undefined);
    configure = vi.fn();
    unload = vi.fn(async () => undefined);
    load = vi.fn(async (_url: string, _start: null, _mime: string) => {
      if (FakePlayer.loadError) throw FakePlayer.loadError;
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

// A made-up token: the real one never appears in the code base.
const TOKEN = 'fake-Token_42';
const CONFIG: TvConfig = { baseUrl: 'https://tv.example.test', token: TOKEN, favourites: [] };
const CHANNEL = { slug: 'digi24', name: 'Digi 24', logo: null };
const NOTHING_ON = { now: null, next: null, progress: null };

let play: ReturnType<typeof vi.fn>;

function renderPlayer(overrides: Partial<Parameters<typeof TvPlayerSheet>[0]> = {}) {
  const props = {
    channel: CHANNEL,
    config: CONFIG,
    onAir: NOTHING_ON,
    canStep: true,
    onStep: vi.fn(),
    onClose: vi.fn(),
    onStarted: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<TvPlayerSheet {...props} />) };
}

const currentPlayer = () => fakes.FakePlayer.instances[fakes.FakePlayer.instances.length - 1];

beforeEach(() => {
  fakes.FakePlayer.instances.length = 0;
  fakes.FakePlayer.loadError = null;
  play =vi.fn(async () => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as () => Promise<void>);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({ stream: 'http://tv.example.test/mpd/digi24', drm: 'http://tv.example.test/drm/digi24' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(document.body.innerHTML).not.toContain(TOKEN);
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TvPlayerSheet', () => {
  it('plays the channel through Shaka with the add-on panel settings and the token on service requests only', async () => {
    const { props, unmount } = renderPlayer();
    expect(screen.getByRole('dialog', { name: 'Digi 24' })).toBeTruthy();

    await waitFor(() => expect(props.onStarted).toHaveBeenCalled());
    const player = currentPlayer();
    expect(player.load).toHaveBeenCalledWith('https://tv.example.test/mpd/digi24', null, 'application/dash+xml');
    const [baseConfiguration] = player.configure.mock.calls[0] as [Record<string, unknown>];
    expect(baseConfiguration).toHaveProperty('streaming.bufferingGoal', 30);
    expect(player.configure).toHaveBeenCalledWith({
      drm: {
        servers: { 'com.widevine.alpha': 'https://tv.example.test/drm/digi24' },
        advanced: { 'com.widevine.alpha': { videoRobustness: [''], audioRobustness: [''] } },
      },
    });

    const request = { uris: ['http://tv.example.test/s/digi24/seg-1.m4s', 'https://cdn.example.test/seg-1.m4s'] };
    player.filters[0](1, request);
    expect(request.uris).toEqual([
      `https://tv.example.test/s/digi24/seg-1.m4s?token=${TOKEN}`,
      'https://cdn.example.test/seg-1.m4s',
    ]);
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
    await waitFor(() => expect(currentPlayer()?.load).toHaveBeenCalledTimes(1));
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
