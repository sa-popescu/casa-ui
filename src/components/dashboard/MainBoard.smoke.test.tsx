// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { NotificationProvider } from '../../context/NotificationProvider';
import {
  getRecordedServiceCalls,
  getStoredSharedHouse,
  getSystemDataAccess,
  getUnansweredMessages,
  resetFakeHomeAssistant,
  setFakeConnectionStatus,
} from './MainBoard.smoke.fixture';
import { MainBoard } from './MainBoard';

// The safety net for splitting MainBoard into hooks: the whole board, rendered
// against a fake Home Assistant behind the panel bridge. Only the transport is
// replaced; registries, generation, persistence and commands run for real.
vi.mock('../../hooks/useHaPanelBridgeConnection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useHaPanelBridgeConnection')>();
  const fixture = await import('./MainBoard.smoke.fixture');
  return { ...actual, useHaPanelBridgeConnection: fixture.useFakePanelBridgeConnection, default: fixture.useFakePanelBridgeConnection };
});

vi.mock('../../hooks/useHaLiveConnection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useHaLiveConnection')>();
  const fixture = await import('./MainBoard.smoke.fixture');
  return { ...actual, useHaLiveConnection: fixture.useIdleLiveConnection, default: fixture.useIdleLiveConnection };
});

// Generous: the first render transforms MainBoard and its lazy pages.
const LOAD_TIMEOUT = 20_000;

function renderBoard() {
  return render(
    <I18nProvider>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/home']}>
          <MainBoard />
        </MemoryRouter>
      </NotificationProvider>
    </I18nProvider>,
  );
}

async function findRoom(name: string) {
  return screen.findByRole('region', { name }, { timeout: LOAD_TIMEOUT });
}

function sidebarButton(name: string) {
  return within(screen.getByTestId('compact-sidebar')).getByRole('button', { name });
}

beforeEach(() => {
  // Vite defines this at build time; Settings shows it.
  vi.stubGlobal('__APP_VERSION__', 'smoke-test');
  // The persistence layer narrates every read and save at info level; warnings
  // and errors still reach the output.
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetFakeHomeAssistant();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.body.style.overflow = '';
});

describe('MainBoard smoke', () => {
  it('builds Home from the areas and devices Home Assistant reports', async () => {
    renderBoard();

    const living = await findRoom('Living room');
    expect(within(living).getByRole('button', { name: 'Turn off Ceiling lamp' })).toBeTruthy();
    expect(within(await findRoom('Kitchen')).getByRole('button', { name: 'Turn on Kettle' })).toBeTruthy();
    expect(within(await findRoom('Bedroom')).getByRole('button', { name: /^Air conditioner,/ })).toBeTruthy();
  }, 30_000);

  it('builds Home on a fresh install and publishes it as the first shared layout', async () => {
    resetFakeHomeAssistant({ sharedHouse: 'none' });
    renderBoard();

    const living = await findRoom('Living room');
    expect(within(living).getByRole('button', { name: 'Turn off Ceiling lamp' })).toBeTruthy();
    await waitFor(() => expect(getStoredSharedHouse()).toMatchObject({ revision: 1, publication: { source: 'edit' } }), {
      timeout: LOAD_TIMEOUT,
    });
    const stored = getStoredSharedHouse() as { dashboard: { sections: { title: string }[] } };
    expect(stored.dashboard.sections.map((section) => section.title)).toEqual(
      expect.arrayContaining(['Living room', 'Kitchen', 'Bedroom']),
    );
  }, 30_000);

  it('says the Casa UI integration is missing instead of saving the layout anywhere else', async () => {
    resetFakeHomeAssistant({ sharedHouse: 'none', integration: 'missing' });
    renderBoard();

    const banner = await screen.findByTestId('casaui-integration-missing', {}, { timeout: LOAD_TIMEOUT });
    expect(within(banner).getByRole('heading', { name: 'The Casa UI integration is missing' })).toBeTruthy();
    expect(within(banner).getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(getStoredSharedHouse()).toBeNull();
    // Nothing is written to the frontend system data, and only the reset
    // marker is read there.
    const access = getSystemDataAccess();
    expect(access.filter((entry) => entry.type === 'frontend/set_system_data')).toEqual([]);
    expect(access.every((entry) => entry.key === 'casaui.dashboard-reset.v1')).toBe(true);
    expect(getUnansweredMessages()).not.toContain('casaui/config/get');
  }, 30_000);

  it('navigates to Rooms, Media, Security and Settings', async () => {
    renderBoard();
    await findRoom('Living room');

    fireEvent.click(sidebarButton('Rooms'));
    expect(await screen.findByTestId('rooms-page-header', {}, { timeout: LOAD_TIMEOUT })).toBeTruthy();

    fireEvent.click(sidebarButton('Media'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Media' }, { timeout: LOAD_TIMEOUT })).toBeTruthy();

    fireEvent.click(sidebarButton('Security'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Security' }, { timeout: LOAD_TIMEOUT })).toBeTruthy();

    fireEvent.click(sidebarButton('Settings'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' }, { timeout: LOAD_TIMEOUT })).toBeTruthy();

    fireEvent.click(sidebarButton('Home'));
    expect(await findRoom('Living room')).toBeTruthy();
  }, 60_000);

  it('switches a device from the tile icon through Home Assistant', async () => {
    renderBoard();
    const kitchen = await findRoom('Kitchen');

    fireEvent.click(within(kitchen).getByRole('button', { name: 'Turn on Kettle' }));

    await waitFor(() =>
      expect(getRecordedServiceCalls()).toContainEqual({
        domain: 'switch',
        service: 'turn_on',
        data: { entity_id: 'switch.kettle' },
      }),
    );
    // The state Home Assistant sends back flips the tile.
    expect(await within(kitchen).findByRole('button', { name: 'Turn off Kettle' })).toBeTruthy();
  }, 30_000);

  it('opens the compact detail sheet from the tile body and closes it', async () => {
    renderBoard();
    const living = await findRoom('Living room');

    fireEvent.click(within(living).getByRole('button', { name: /^Ceiling lamp,/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Ceiling lamp' });
    expect(sheet).toBeTruthy();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Close device panel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ceiling lamp' })).toBeNull());
  }, 30_000);

  it('opens a player’s detail from the Media page', async () => {
    renderBoard();
    await findRoom('Living room');

    fireEvent.click(sidebarButton('Media'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Television' }, { timeout: LOAD_TIMEOUT }));
    const sheet = await screen.findByRole('dialog', { name: 'Television' });
    expect(within(sheet).getByTestId('compact-device-detail')).toBeTruthy();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Close device panel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Television' })).toBeNull());
  }, 60_000);

  it('edits a card’s settings from Home’s edit mode, through the edit session', async () => {
    renderBoard();
    await findRoom('Living room');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Settings for Ceiling lamp' }, { timeout: LOAD_TIMEOUT }));
    const sheet = await screen.findByRole('dialog', { name: 'Ceiling lamp' });
    expect(within(sheet).getByTestId('card-settings')).toBeTruthy();

    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Big lamp' } });
    expect(await screen.findByRole('dialog', { name: 'Big lamp' })).toBeTruthy();
    // Unsaved until the session is saved, like every other edit.
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    fireEvent.click(within(screen.getByRole('dialog', { name: 'Big lamp' })).getByRole('button', { name: 'Close card settings' }));
    await waitFor(() => expect(screen.queryByTestId('card-settings')).toBeNull());
  }, 60_000);

  it('sets the weather’s unit from Home’s edit mode, even on a layout with no weather section yet', async () => {
    renderBoard();
    await findRoom('Living room');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Weather' }, { timeout: LOAD_TIMEOUT }));
    const sheet = await screen.findByTestId('weather-settings');
    const fahrenheit = within(sheet).getByRole('radio', { name: '°F' });
    expect(fahrenheit.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(fahrenheit);
    await waitFor(() => expect(within(screen.getByTestId('weather-settings')).getByRole('radio', { name: '°F' }).getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  }, 60_000);

  it("offers an administrator Home Assistant's own settings, out of the panel", async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderBoard();
    await findRoom('Living room');
    const order = within(screen.getByTestId('compact-sidebar'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('data-nav-id'));
    expect(order.indexOf('home-assistant')).toBe(order.indexOf('settings') + 1);
    fireEvent.click(sidebarButton('Home Assistant'));
    expect(open).toHaveBeenCalledWith('/config', '_top');
    open.mockRestore();
  }, 60_000);

  it('reaches Radio and the music library from Media, with TV beside it', async () => {
    renderBoard();
    await findRoom('Living room');

    const order = within(screen.getByTestId('compact-sidebar'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('data-nav-id'));
    expect(order.indexOf('tv')).toBe(order.indexOf('media') + 1);
    // Radio is a tab of Media, not an entry of its own.
    expect(order).not.toContain('radio');

    fireEvent.click(sidebarButton('Media'));
    const views = await screen.findByRole('navigation', { name: 'Media views' }, { timeout: LOAD_TIMEOUT });
    fireEvent.click(within(views).getByRole('button', { name: 'Radio' }));
    const radioPage = await screen.findByTestId('radio-page', {}, { timeout: LOAD_TIMEOUT });
    expect(sidebarButton('Media').getAttribute('aria-current')).toBe('page');

    fireEvent.click(within(within(radioPage).getByRole('navigation', { name: 'Media views' })).getByRole('button', { name: 'Library' }));
    expect(await screen.findByTestId('music-library-page', {}, { timeout: LOAD_TIMEOUT })).toBeTruthy();
    // The library is a view of Media: Media stays the current page.
    expect(sidebarButton('Media').getAttribute('aria-current')).toBe('page');
  }, 60_000);

  it('keeps the tiles but takes their toggles away while offline', async () => {
    renderBoard();
    const kitchen = await findRoom('Kitchen');
    expect(within(kitchen).getByRole('button', { name: 'Turn on Kettle' })).toBeTruthy();

    act(() => setFakeConnectionStatus('offline'));

    await waitFor(() => expect(within(kitchen).queryByRole('button', { name: 'Turn on Kettle' })).toBeNull());
    // The tile is still there and still opens its detail.
    expect(within(kitchen).getByRole('button', { name: /^Kettle,/ })).toBeTruthy();
    expect(getRecordedServiceCalls()).toEqual([]);
  }, 30_000);
});
