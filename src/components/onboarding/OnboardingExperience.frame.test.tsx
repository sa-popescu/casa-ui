// @vitest-environment jsdom

import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { HASS_TOKENS_KEY } from '../../services/haLive';
import type { SetupJourney } from '../../services/setupJourney';
import { at } from '../../test/must';
import { OnboardingExperience } from './OnboardingExperience';

// The first-run setup inside a frame and on a page of its own, side by side.
// The page around a frame is the only way in there: no address step, no
// sign-in started or finished, and the session in storage left alone.

const OAUTH_STATE_KEY = 'ha.dashboard.oauth.state';
// What an earlier sign-in left in storage. The values are made up.
const STORED_SESSION = JSON.stringify({
  hassUrl: 'https://ha.example.test',
  clientId: 'https://ha.example.test/',
  expires: 1,
  refresh_token: 'stored-refresh',
  access_token: 'stored-access',
  expires_in: 1800,
});

// The two connections the setup chooses between, as the tests set them up.
const fakes = vi.hoisted(() => ({
  panelAnswered: false,
  panelConnect: vi.fn(async () => undefined),
  panelDisconnect: vi.fn(),
  panelCallApi: vi.fn(async (_message: Record<string, unknown>) => null as unknown),
  directConnect: vi.fn(async () => undefined),
  directDisconnect: vi.fn(),
  directCallApi: vi.fn(async (_message: Record<string, unknown>) => null as unknown),
}));

vi.mock('../../hooks/useHaLiveConnection', async () => {
  const { createHaEntityStore } = await import('../../services/haEntityStore');
  const store = createHaEntityStore();
  return {
    useHaLiveConnection: () => ({
      status: 'disconnected',
      error: null,
      store,
      haAreas: [],
      connect: fakes.directConnect,
      disconnect: fakes.directDisconnect,
      callApi: fakes.directCallApi,
    }),
  };
});

vi.mock('../../hooks/useHaPanelBridgeConnection', async () => {
  const { createHaEntityStore } = await import('../../services/haEntityStore');
  const store = createHaEntityStore({ 'light.kitchen': { state: 'on', rawAttributes: {} } });
  return {
    useHaPanelBridgeConnection: () => ({
      isManagedByParent: fakes.panelAnswered,
      hassUrl: fakes.panelAnswered ? 'https://ha.example.test' : '',
      locale: null,
      status: fakes.panelAnswered ? 'connected' : 'connecting',
      error: null,
      store,
      haAreas: [],
      connect: fakes.panelConnect,
      disconnect: fakes.panelDisconnect,
      callApi: fakes.panelCallApi,
    }),
  };
});

const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');

function insideFrame() {
  Object.defineProperty(window, 'parent', { configurable: true, value: {} });
}

function journeyAt(phase: SetupJourney['phase'], connectionMethod?: SetupJourney['connectionMethod']): SetupJourney {
  return { version: 2, phase, connectionMethod, hassUrl: 'https://ha.example.test', updatedAt: Date.now() };
}

function renderSetup(initialJourney: SetupJourney) {
  const changes: SetupJourney[] = [];
  function Harness() {
    const [journey, setJourney] = useState(initialJourney);
    return (
      <OnboardingExperience
        journey={journey}
        onJourneyChange={(next) => {
          changes.push(next);
          setJourney(next);
        }}
      />
    );
  }
  render(
    <MemoryRouter initialEntries={['/setup']}>
      <I18nProvider>
        <Harness />
      </I18nProvider>
    </MemoryRouter>,
  );
  return changes;
}

// Every read, write and removal of the stored session, by anyone.
function watchStoredSession() {
  const spies = [
    vi.spyOn(Storage.prototype, 'getItem'),
    vi.spyOn(Storage.prototype, 'setItem'),
    vi.spyOn(Storage.prototype, 'removeItem'),
  ];
  return () => spies.flatMap((spy) => spy.mock.calls.filter((call) => call[0] === HASS_TOKENS_KEY));
}

// The address Home Assistant sends the browser back to after a sign-in, with
// the state this page is waiting for.
function arriveFromSignIn() {
  const state = JSON.stringify({
    nonce: 'a-nonce-of-sixteen-characters',
    hassUrl: 'https://ha.example.test',
    returnTo: '/setup',
    issuedAt: Date.now(),
  });
  window.sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const address = `/setup?ha_oauth_callback=1&code=one-time-code&state=${encodeURIComponent(state)}`;
  window.history.replaceState(null, '', address);
  return { state, address };
}

// Home Assistant's token endpoint, which never answers: the tests only ask
// whether it was called.
function tokenEndpoint() {
  const fetchMock = vi.fn((_address: string, _init?: RequestInit) => new Promise<Response>(() => undefined));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const manualButton = () => screen.queryByRole('button', { name: 'Configure manually' });
const addressField = () => screen.queryByLabelText('Server address');
const searching = () => screen.queryByRole('heading', { name: 'Looking for your home' });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  window.localStorage.setItem(HASS_TOKENS_KEY, STORED_SESSION);
  fakes.panelAnswered = false;
  for (const fake of Object.values(fakes)) {
    if (typeof fake === 'function') fake.mockClear();
  }
  fakes.panelCallApi.mockImplementation(async () => null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (originalParent) {
    Object.defineProperty(window, 'parent', originalParent);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('looking for the home on a page of its own', () => {
  it('offers the manual connection and moves to the address step by itself', async () => {
    const changes = renderSetup(journeyAt('discover'));
    expect(manualButton()).toBeTruthy();

    await act(async () => vi.advanceTimersByTimeAsync(1_500));

    expect(changes.at(-1)).toMatchObject({ phase: 'server', connectionMethod: 'direct' });
    expect(addressField()).toBeTruthy();
  });
});

describe('looking for the home inside a frame', () => {
  beforeEach(insideFrame);

  it('offers no manual connection', () => {
    renderSetup(journeyAt('discover', 'panel'));

    expect(searching()).toBeTruthy();
    expect(manualButton()).toBeNull();
  });

  it('keeps waiting for the page around it, and asks it again', async () => {
    const changes = renderSetup(journeyAt('discover', 'panel'));
    const askedAtFirst = fakes.panelConnect.mock.calls.length;

    await act(async () => vi.advanceTimersByTimeAsync(5_100));
    expect(fakes.panelConnect.mock.calls.length).toBe(askedAtFirst + 1);
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(fakes.panelConnect.mock.calls.length).toBe(askedAtFirst + 2);

    expect(changes).toEqual([]);
    expect(searching()).toBeTruthy();
    expect(addressField()).toBeNull();
  });

  it('stops asking once the page around it has answered', async () => {
    fakes.panelAnswered = true;
    renderSetup(journeyAt('discover', 'panel'));
    const askedAtFirst = fakes.panelConnect.mock.calls.length;

    await act(async () => vi.advanceTimersByTimeAsync(10_100));

    expect(fakes.panelConnect.mock.calls.length).toBe(askedAtFirst);
    expect(screen.getByRole('heading', { name: 'We found your home' })).toBeTruthy();
    expect(manualButton()).toBeNull();
  });

  it.each(['server', 'authorize'] as const)(
    'goes back to looking when a journey was left on the %s step',
    (phase) => {
      renderSetup(journeyAt(phase, 'direct'));

      expect(searching()).toBeTruthy();
      expect(addressField()).toBeNull();
      expect(screen.queryByRole('button', { name: 'Continue to Home Assistant' })).toBeNull();
    },
  );

  it('reads a journey marked direct as the panel connection', async () => {
    fakes.panelAnswered = true;
    fakes.panelCallApi.mockImplementation(async (message: Record<string, unknown>) => {
      if (message.type === 'casaui/config/get') throw new Error('Unknown command.');
      return null;
    });

    renderSetup(journeyAt('scan', 'direct'));
    await act(async () => vi.advanceTimersByTimeAsync(7_000));

    // The scan ran on the panel's connection; the direct one was never opened.
    expect(fakes.panelCallApi.mock.calls.map(([message]) => message.type)).toContain('casaui/config/get');
    expect(fakes.directConnect).not.toHaveBeenCalled();
    expect(fakes.directCallApi).not.toHaveBeenCalled();
  });

  it('does not finish a sign-in: no token is asked for and nothing is stored', async () => {
    const fetchMock = tokenEndpoint();
    const { state, address } = arriveFromSignIn();
    const touches = watchStoredSession();

    const changes = renderSetup(journeyAt('authorize', 'direct'));
    await act(async () => vi.advanceTimersByTimeAsync(100));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(touches()).toEqual([]);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
    expect(window.sessionStorage.getItem(OAUTH_STATE_KEY)).toBe(state);
    expect(`${window.location.pathname}${window.location.search}`).toBe(address);
    expect(changes).toEqual([]);
  });

});

describe('the way back from a sign-in on a page of its own', () => {
  it('exchanges the code, as before', async () => {
    const fetchMock = tokenEndpoint();
    arriveFromSignIn();

    renderSetup(journeyAt('authorize', 'direct'));
    await act(async () => vi.advanceTimersByTimeAsync(100));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(at(fetchMock.mock.calls, 0)[0]).toBe('https://ha.example.test/auth/token');
  });
});

describe('going back to the connection from a later step', () => {
  // The step that offers an existing Casa UI configuration: its Back is the
  // way back to the connection.
  const existingStep = (connectionMethod: SetupJourney['connectionMethod']): SetupJourney => ({
    ...journeyAt('existing', connectionMethod),
    existingConfiguration: { revision: 3, updatedAt: '2026-10-01T10:00:00Z', sections: 2, widgets: 9 },
  });
  const goBack = () => fireEvent.click(at(screen.getAllByRole('button', { name: 'Back' }), 0));

  it('forgets the stored session on a page of its own, as before', () => {
    const changes = renderSetup(existingStep('direct'));

    goBack();

    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBeNull();
    expect(fakes.directDisconnect).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)).toMatchObject({ phase: 'server', connectionMethod: 'direct' });
  });

  it('forgets nothing inside a frame, whatever the journey says', () => {
    insideFrame();
    const touches = watchStoredSession();
    const changes = renderSetup(existingStep('direct'));

    goBack();

    expect(touches()).toEqual([]);
    expect(window.localStorage.getItem(HASS_TOKENS_KEY)).toBe(STORED_SESSION);
    expect(fakes.directDisconnect).not.toHaveBeenCalled();
    expect(changes.at(-1)).toMatchObject({ phase: 'discover', connectionMethod: 'panel' });
  });
});
