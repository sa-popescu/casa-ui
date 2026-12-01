import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HASS_TOKENS_KEY, clearHassAuthTokensStorage } from '../services/haLive';
import { readSetupJourney, saveSetupJourney } from '../services/setupJourney';
import { StandaloneGate, prepareJourneyAfterSignIn } from './StandaloneGate';

function storeSession(hassUrl = window.location.origin) {
  window.localStorage.setItem(
    HASS_TOKENS_KEY,
    JSON.stringify({
      hassUrl,
      clientId: `${hassUrl}/`,
      access_token: 'A',
      refresh_token: 'R',
      expires_in: 1800,
      expires: Date.now() + 1_800_000,
    }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('the installed app front door', () => {
  it('lets the app through anywhere but on the installed app address', () => {
    window.history.replaceState(null, '', '/');
    render(<StandaloneGate><p>the app</p></StandaloneGate>);
    expect(screen.getByText('the app')).toBeTruthy();
  });

  it('opens the app on its address once a session is there, and closes it when the session goes', async () => {
    window.history.replaceState(null, '', '/casaui_app/');
    storeSession();
    render(<StandaloneGate><p>the app</p></StandaloneGate>);

    expect(await screen.findByText('the app')).toBeTruthy();
    act(() => clearHassAuthTokensStorage());
    expect(screen.queryByText('the app')).toBeNull();
  });

  it('starts a new device past the steps that pick a server and sign in', () => {
    prepareJourneyAfterSignIn(window.localStorage, 'https://casaui.bluemouse.cc');
    expect(readSetupJourney(window.localStorage)).toMatchObject({
      phase: 'scan',
      hassUrl: 'https://casaui.bluemouse.cc',
      connectionMethod: 'direct',
    });
  });

  it('keeps a finished setup, pointed at this address', () => {
    saveSetupJourney({ phase: 'done', connectionMethod: 'direct', hassUrl: 'http://192.168.0.50:8123' }, window.localStorage);
    prepareJourneyAfterSignIn(window.localStorage, 'https://casaui.bluemouse.cc');
    expect(readSetupJourney(window.localStorage)).toMatchObject({ phase: 'done', hassUrl: 'https://casaui.bluemouse.cc' });
  });
});
