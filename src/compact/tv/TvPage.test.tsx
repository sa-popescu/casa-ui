import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TvPage from './TvPage';

// A made-up token: the real one never appears in the code base.
const TOKEN = 'fake-Token_42';
const BASE = 'https://digitv.bluemouse.cc';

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

// Home Assistant's frontend/get_system_data and set_system_data, in memory.
function homeAssistant(initial: Stored) {
  let stored = initial;
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    if (message.type === 'frontend/get_system_data') return { value: stored };
    if (message.type === 'frontend/set_system_data') {
      stored = message.value as Stored;
      return null;
    }
    throw new Error('unknown command');
  });
  return { callApi, stored: () => stored };
}

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.clear();
});

afterEach(() => {
  // Whatever happened, the token was never put on screen.
  expect(document.body.innerHTML).not.toContain(TOKEN);
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TvPage before the TV is set up', () => {
  it('opens the setup sheet for an administrator and saves the service for everyone', async () => {
    const ha = homeAssistant(null);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<TvPage connected callApi={ha.callApi} canConfigure userId="admin" />);

    const dialog = await screen.findByRole('dialog', { name: 'Set up TV' });
    expect((screen.getByLabelText('Service address') as HTMLInputElement).value).toBe(BASE);
    const token = screen.getByLabelText('Token') as HTMLInputElement;
    expect(token.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter the token.')).toBeTruthy();

    fireEvent.change(token, { target: { value: TOKEN } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(dialog.isConnected).toBe(false));

    const saved = ha.stored() as { apps: Record<string, unknown>; updatedByUserId: string };
    expect(saved.apps['tv.digitv']).toEqual({ version: 1, baseUrl: BASE, token: TOKEN, favourites: [] });
    expect(saved.updatedByUserId).toBe('admin');
    // Saved, then the page tries the service, which is not answering here.
    expect(await screen.findByText('TV only works when you are connected to the home network.')).toBeTruthy();
  });

  it('tells a household member that an administrator has to set it up', async () => {
    const ha = homeAssistant(documentWith(undefined));
    render(<TvPage connected callApi={ha.callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByText('TV is not set up yet. An administrator has to set it up.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('TvPage once set up', () => {
  const configured = () => homeAssistant(documentWith({ version: 1, baseUrl: BASE, token: TOKEN, favourites: ['tvr1'] }));

  it('says plainly that the TV works at home only when the service does not answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<TvPage connected callApi={configured().callApi} canConfigure={false} userId="member" />);
    expect(await screen.findByText('TV only works when you are connected to the home network.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('lists favourites first with what is on, and filters by search', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    fetchMock.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/channels') {
        return jsonResponse([
          { slug: 'digi24', name: 'Digi 24', img: '' },
          { slug: 'tvr1', name: 'TVR 1', img: '' },
        ]);
      }
      if (path === '/now') {
        return jsonResponse({ digi24: { now: { title: 'Știrile zilei', start: nowSeconds - 60, stop: nowSeconds + 60 }, next: null } });
      }
      throw new TypeError('Failed to fetch');
    });
    render(<TvPage connected callApi={configured().callApi} canConfigure={false} userId="member" />);

    const favourites = await screen.findByRole('region', { name: 'Favourites' });
    expect(favourites.textContent).toContain('TVR 1');
    expect(await screen.findByText('Știrile zilei')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove TVR 1 from favourites' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'stiri' } });
    expect(screen.getByRole('button', { name: 'Watch Digi 24' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Watch TVR 1' })).toBeNull();

    // A member's favourites stay on this device.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Digi 24 to favourites' }));
    expect(JSON.parse(window.localStorage.getItem('casaui.tv.favourites.v1') ?? '[]')).toEqual(['tvr1', 'digi24']);
  });
});
