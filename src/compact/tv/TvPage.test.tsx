import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetTvDeviceSupport } from './tvDeviceSupport';
import TvPage from './TvPage';
import { createFakeSharedDocumentServer } from '../../services/haSharedDocuments.fixture';

// A made-up token and session: the real ones never appear in the code base.
const OLD_TOKEN = 'fake-Token_42';
const SESSION = `${'sssss'.repeat(8)}SSS`;
const PREFIX = `/api/casaui/tv/${SESSION}`;

type Stored = Record<string, unknown> | null;

function documentWith(tv: unknown, revision = 3) {
  return {
    schema: 'casaui-app-configurations',
    version: 1,
    revision,
    updatedAt: new Date('2026-09-29T10:00:00Z').toISOString(),
    updatedByUserId: 'admin',
    apps: tv === undefined ? {} : { 'tv.digitv': tv },
  };
}

// The Casa UI integration in memory: the shared app configurations
// (casaui/config/get and set) and casaui/tv/session.
function homeAssistant(initial: Stored, tv: Record<string, unknown> = { available: true, prefix: PREFIX, expires_at: Math.floor(Date.now() / 1000) + 43_200 }) {
  const server = createFakeSharedDocumentServer({ app_configurations: initial });
  let session = tv;
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    const answer = server.handle(message);
    if (answer !== null) return answer;
    if (message.type === 'casaui/tv/session') return session;
    throw new Error('unknown command');
  });
  return {
    callApi,
    server,
    stored: () => server.value('app_configurations') as Stored,
    setSession: (next: Record<string, unknown>) => {
      session = next;
    },
    sessionCalls: () => callApi.mock.calls.filter(([message]) => message.type === 'casaui/tv/session').length,
  };
}

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
const consoleCalls: unknown[][] = [];

// The browser: with Widevine (what requestMediaKeySystemAccess answers), or
// an iPhone without it but with its own HLS player.
function browser({ widevine, iPhone = false }: { widevine: boolean; iPhone?: boolean }) {
  forgetTvDeviceSupport();
  Object.defineProperty(navigator, 'requestMediaKeySystemAccess', {
    configurable: true,
    value: vi.fn(async () => {
      if (!widevine) throw new DOMException('Unsupported keySystem', 'NotSupportedError');
      return {};
    }),
  });
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) =>
    iPhone && type === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
  );
  if (iPhone) {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
    );
  }
}

beforeEach(() => {
  browser({ widevine: true });
  // jsdom has no media playback; the player only needs these to exist.
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.clear();
  consoleCalls.length = 0;
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    consoleCalls.push(args);
  });
});

afterEach(() => {
  // Whatever happened, neither the old token nor the session was put on
  // screen or in a log line.
  expect(document.body.innerHTML).not.toContain(OLD_TOKEN);
  expect(document.body.innerHTML).not.toContain(SESSION);
  expect(JSON.stringify(consoleCalls.map((args) => args.map(String)))).not.toContain(OLD_TOKEN);
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'requestMediaKeySystemAccess');
  forgetTvDeviceSupport();
});

function channelsAndGuide() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  fetchMock.mockImplementation(async (url: string) => {
    if (url === `${PREFIX}/channels`) {
      return jsonResponse([
        { slug: 'digi24', name: 'Digi 24', img: '' },
        { slug: 'tvr1', name: 'TVR 1', img: '' },
      ]);
    }
    if (url === `${PREFIX}/now`) {
      return jsonResponse({ digi24: { now: { title: 'Știrile zilei', start: nowSeconds - 60, stop: nowSeconds + 60 }, next: null } });
    }
    throw new TypeError('Failed to fetch');
  });
}

describe('TvPage through the Home Assistant relay', () => {
  it('lists favourites first with what is on, and filters by search', async () => {
    const ha = homeAssistant(documentWith({ version: 2, favourites: ['tvr1'] }));
    channelsAndGuide();
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);

    const favourites = await screen.findByRole('region', { name: 'Favourites' });
    expect(favourites.textContent).toContain('TVR 1');
    expect(await screen.findByText('Știrile zilei')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove TVR 1 from favourites' }).getAttribute('aria-pressed')).toBe('true');
    // Nothing to set up any more.
    expect(screen.queryByRole('button', { name: /set up/i })).toBeNull();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'stiri' } });
    expect(screen.getByRole('button', { name: 'Watch Digi 24' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Watch TVR 1' })).toBeNull();

    // A member's favourites stay on this device.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Digi 24 to favourites' }));
    expect(JSON.parse(window.localStorage.getItem('casaui.tv.favourites.v1') ?? '[]')).toEqual(['tvr1', 'digi24']);
  });

  it('works without any stored TV settings', async () => {
    const ha = homeAssistant(null);
    channelsAndGuide();
    render(<TvPage connected callApi={ha.callApi} canConfigure userId="admin" />);
    expect(await screen.findByRole('region', { name: 'All channels' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    // With Widevine every channel plays: nothing dimmed, nothing to explain.
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(document.querySelector('[data-unplayable]')).toBeNull();
  });

  it('says plainly when the add-on is missing, stopped or silent, and tries again on request', async () => {
    const ha = homeAssistant(documentWith(undefined), { available: false, reason: 'not_installed' });
    const { unmount } = render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByText('The DigiTV add-on is not installed in Home Assistant.')).toBeTruthy();

    ha.setSession({ available: false, reason: 'stopped' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The DigiTV add-on is stopped. Start it in Home Assistant, then try again.')).toBeTruthy();

    ha.setSession({ available: false, reason: 'unreachable' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The DigiTV add-on is not answering. Try again in a moment.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();
  });

  it('waits for Home Assistant and starts once it is connected', async () => {
    const ha = homeAssistant(documentWith(undefined));
    channelsAndGuide();
    const { rerender } = render(<TvPage connected={false} callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(
      await screen.findByText('Home Assistant is not connected, so TV cannot start. It starts by itself once the connection is back.'),
    ).toBeTruthy();
    expect(ha.sessionCalls()).toBe(0);

    rerender(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByRole('region', { name: 'All channels' })).toBeTruthy();
    expect(ha.sessionCalls()).toBe(1);
  });

  it('says so when the integration does not know the command', async () => {
    const ha = homeAssistant(documentWith(undefined));
    ha.callApi.mockImplementation(async (message: Record<string, unknown>) => {
      const answer = ha.server.handle(message);
      if (answer !== null) return answer;
      throw new Error('Unknown command.');
    });
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByText('TV is not answering properly through Home Assistant. Try again in a moment.')).toBeTruthy();
  });

  it('removes the old address and token from the shared settings on an administrator visit', async () => {
    const ha = homeAssistant(
      documentWith({ version: 1, baseUrl: 'https://digitv.example.test', token: OLD_TOKEN, favourites: ['tvr1'] }),
    );
    channelsAndGuide();
    render(<TvPage connected callApi={ha.callApi} canConfigure userId="admin" />);

    await waitFor(() => {
      const saved = ha.stored() as { apps: Record<string, unknown>; revision: number };
      expect(saved.apps['tv.digitv']).toEqual({ version: 2, favourites: ['tvr1'] });
      expect(saved.revision).toBe(4);
    });
    expect(JSON.stringify(ha.stored())).not.toContain(OLD_TOKEN);
    const favourites = await screen.findByRole('region', { name: 'Favourites' });
    expect(favourites.textContent).toContain('TVR 1');
  });

  it('leaves the old settings alone for a household member, who cannot write them', async () => {
    const legacy = documentWith({ version: 1, baseUrl: 'https://digitv.example.test', token: OLD_TOKEN, favourites: [] });
    const ha = homeAssistant(legacy);
    channelsAndGuide();
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByRole('region', { name: 'All channels' })).toBeTruthy();
    expect(ha.callApi.mock.calls.some(([message]) => message.type === 'casaui/config/set')).toBe(false);
  });
});

describe('TvPage on a device without Widevine', () => {
  function lineupWithClearChannels() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === `${PREFIX}/channels`) {
        return jsonResponse([
          { slug: 'digi24', name: 'Digi 24', img: '', clear: true },
          { slug: 'digisport1', name: 'Digi Sport 1', img: '' },
          { slug: 'tvr1', name: 'TVR 1', img: '', clear: true },
        ]);
      }
      if (url === `${PREFIX}/now`) return jsonResponse({});
      throw new TypeError('Failed to fetch');
    });
  }

  it('explains, lists only what plays on an iPhone, and dims the rest once the filter is off', async () => {
    browser({ widevine: false, iPhone: true });
    const ha = homeAssistant(documentWith({ version: 2, favourites: ['digisport1'] }));
    lineupWithClearChannels();
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);

    const note = await screen.findByRole('note');
    expect(note.textContent).toBe(
      'iPhone and iPad (Apple) cannot play the protected Digi channels. The free channels play: Digi 24 and TVR 1. On a computer, on Android or on the TV, they all play.',
    );
    const filter = screen.getByRole('checkbox', { name: 'Only what plays on this device' }) as HTMLInputElement;
    expect(filter.checked).toBe(true);
    // The favourite that cannot play here is not listed while the filter is on.
    expect(screen.queryByRole('region', { name: 'Favourites' })).toBeNull();
    const all = screen.getByRole('region', { name: 'All channels' });
    expect(within(all).getAllByRole('button', { name: /^Watch / }).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Watch Digi 24',
      'Watch TVR 1',
    ]);

    fireEvent.click(filter);
    expect(window.localStorage.getItem('casaui.tv.onlyPlayable.v1')).toBe('false');
    const favourites = await screen.findByRole('region', { name: 'Favourites' });
    const dimmed = within(favourites).getByRole('button', { name: 'Watch Digi Sport 1' });
    expect(dimmed.closest('li')?.hasAttribute('data-unplayable')).toBe(true);
    expect(within(favourites).getByText('Does not play on this device')).toBeTruthy();
    expect(document.querySelectorAll('[data-unplayable]')).toHaveLength(1);

    // Opening it explains instead of asking the relay for a stream it cannot play.
    fireEvent.click(dimmed);
    expect(
      await screen.findByText('This channel is protected and cannot play on this device. Only the free channels play here.'),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/stream/'))).toBe(false);
  });

  it('remembers that the filter was turned off on this device', async () => {
    browser({ widevine: false, iPhone: true });
    window.localStorage.setItem('casaui.tv.onlyPlayable.v1', 'false');
    const ha = homeAssistant(documentWith(undefined));
    lineupWithClearChannels();
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    const filter = (await screen.findByRole('checkbox', { name: 'Only what plays on this device' })) as HTMLInputElement;
    expect(filter.checked).toBe(false);
    expect(screen.getByRole('button', { name: 'Watch Digi Sport 1' })).toBeTruthy();
  });

  it('says what plays elsewhere when an older add-on marks no channel as clear', async () => {
    browser({ widevine: false });
    const ha = homeAssistant(documentWith(undefined));
    channelsAndGuide();
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    const note = await screen.findByRole('note');
    expect(note.textContent).toBe(
      'This browser cannot play the protected Digi channels (Widevine). In Chrome, Edge or Firefox on a computer, on Android or on the TV, they all play.',
    );
    // Nothing would be left to list, so there is no filter; every channel is dimmed.
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(document.querySelectorAll('[data-unplayable]')).toHaveLength(2);
  });
});
