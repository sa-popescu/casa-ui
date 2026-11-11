// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from './i18n/I18nProvider';
import { BABY_MONITOR_ROUTE, buildStandaloneLocation } from './navigation/standaloneRoutes';

// The app shell, reduced to what the monitor must preserve: state that only
// survives if the shell is never unmounted, and a way to open the monitor the
// way the navigation does.
const shellMounts = vi.hoisted(() => ({ count: 0 }));
vi.mock('./components/onboarding/ExperienceGate', async () => {
  const React = await import('react');
  const { useNavigate } = await import('react-router');
  const routes = await import('./navigation/standaloneRoutes');
  function ExperienceGate() {
    const navigate = useNavigate();
    const [plays, setPlays] = React.useState(0);
    React.useEffect(() => {
      shellMounts.count += 1;
    }, []);
    return React.createElement(
      'div',
      null,
      React.createElement('button', { type: 'button', onClick: () => setPlays((value) => value + 1) }, `Radio ${plays}`),
      React.createElement(
        'button',
        {
          type: 'button',
          onClick: () =>
            navigate(routes.buildStandaloneLocation(routes.BABY_MONITOR_ROUTE), {
              state: routes.buildStandaloneNavigationState(),
            }),
        },
        'Bebe',
      ),
    );
  }
  return { ExperienceGate, default: ExperienceGate };
});

vi.mock('./hooks/useHaPanelBridgeConnection', () => ({
  useHaPanelBridgeConnection: () => ({
    status: 'connected',
    hassUrl: 'https://ha.example.test',
    callApi: vi.fn(),
    callService: vi.fn(),
    supportsWebrtcSigning: true,
  }),
}));

vi.mock('./components/camera/LiveCameraSurface', () => ({
  LiveCameraSurface: () => null,
}));

let currentLocation = { search: '', key: '' };
function LocationProbe() {
  const location = useLocation();
  currentLocation = { search: location.search, key: location.key };
  return null;
}

function renderApp(initialEntries: Array<string | { pathname: string; search: string }>) {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={initialEntries}>
        <App />
        <LocationProbe />
      </MemoryRouter>
    </I18nProvider>,
  );
}

beforeEach(() => {
  shellMounts.count = 0;
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

// The monitor page is loaded on demand: on a busy machine that takes longer
// than the one second a find waits by default.
const findMonitorPage = () => screen.findByTestId('baby-monitor-page', undefined, { timeout: 10_000 });

describe('App and the baby monitor', () => {
  it('opens the monitor over the shell and goes back to where the user was', async () => {
    renderApp(['/']);
    const radio = screen.getByRole('button', { name: 'Radio 0' });
    fireEvent.click(radio);
    expect(screen.getByRole('button', { name: 'Radio 1' })).toBeTruthy();
    const entryKey = currentLocation.key;

    const bebe = screen.getByRole('button', { name: 'Bebe' });
    bebe.focus();
    fireEvent.click(bebe);
    expect(await findMonitorPage()).toBeTruthy();
    expect(currentLocation.search).toContain('route=%2Fbebe');

    // The shell is still there, inert and with its state, not remounted.
    const shell = screen.getByTestId('app-shell');
    expect(shell.hasAttribute('inert')).toBe(true);
    expect(shell.textContent).toContain('Radio 1');
    expect(shellMounts.count).toBe(1);
    // The title takes the focus in an effect, a moment after the page is in the document.
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Baby'));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await act(async () => undefined);

    expect(screen.queryByTestId('baby-monitor-page')).toBeNull();
    expect(currentLocation.key).toBe(entryKey);
    expect(currentLocation.search).toBe('');
    expect(screen.getByTestId('app-shell').hasAttribute('inert')).toBe(false);
    expect(screen.getByRole('button', { name: 'Radio 1' })).toBeTruthy();
    expect(shellMounts.count).toBe(1);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Bebe' }));
  });

  it('starts only the monitor on a direct load, and Back falls back to Home', async () => {
    renderApp([buildStandaloneLocation(BABY_MONITOR_ROUTE)]);
    expect(await findMonitorPage()).toBeTruthy();
    expect(screen.queryByTestId('app-shell')).toBeNull();
    expect(shellMounts.count).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await act(async () => undefined);

    expect(screen.queryByTestId('baby-monitor-page')).toBeNull();
    expect(currentLocation.search).toBe('');
    expect(screen.getByTestId('app-shell')).toBeTruthy();
    expect(shellMounts.count).toBe(1);
  });

  it('keeps the monitor at ?route=/bebe on the document path, so a reload lands on it', async () => {
    renderApp(['/']);
    fireEvent.click(screen.getByRole('button', { name: 'Bebe' }));
    await findMonitorPage();
    const location = buildStandaloneLocation(BABY_MONITOR_ROUTE);
    expect(currentLocation.search).toBe(location.search);
  });
});
