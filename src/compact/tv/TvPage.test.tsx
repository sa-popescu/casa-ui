import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TvPage from './TvPage';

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

// Home Assistant's frontend/get_system_data and set_system_data, in memory,
// and the Casa UI integration's casaui/tv/session.
function homeAssistant(initial: Stored, tv: Record<string, unknown> = { available: true, prefix: PREFIX, expires_at: Math.floor(Date.now() / 1000) + 43_200 }) {
  let stored = initial;
  let session = tv;
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    if (message.type === 'frontend/get_system_data') return { value: stored };
    if (message.type === 'frontend/set_system_data') {
      stored = message.value as Stored;
      return null;
    }
    if (message.type === 'casaui/tv/session') return session;
    throw new Error('unknown command');
  });
  return {
    callApi,
    stored: () => stored,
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

beforeEach(() => {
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
      if (message.type === 'frontend/get_system_data') return { value: null };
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
    expect(ha.callApi.mock.calls.some(([message]) => message.type === 'frontend/set_system_data')).toBe(false);
  });
});
