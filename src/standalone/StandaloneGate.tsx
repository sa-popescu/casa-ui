// The installed app's front door. On Casa UI's own address (APP_URL_PATH) the
// app needs a session of its own before anything else: without one it shows
// Casa UI's sign-in, never Home Assistant's. Signed in, the setup journey
// starts past its connection steps (the server is the page's own address)
// and the app runs as everywhere else. When the session goes (signed out, or
// refused by Home Assistant) the sign-in comes back.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { hasAppSession, SESSION_CLEARED_EVENT } from '../services/haLoginFlow';
import { resolveRuntimeMode } from '../services/runtimeMode';
import { readSetupJourney, saveSetupJourney } from '../services/setupJourney';
import { StandaloneSignIn } from './StandaloneSignIn';

type GateState = 'checking' | 'signed-out' | 'signed-in';

/** After a sign-in: the journey skips the steps that pick a server and sign in to it. */
export function prepareJourneyAfterSignIn(storage: Storage, origin: string) {
  const journey = readSetupJourney(storage, { embedded: false });
  if (journey.phase === 'done') {
    if (journey.hassUrl !== origin || journey.connectionMethod !== 'direct') {
      saveSetupJourney({ ...journey, hassUrl: origin, connectionMethod: 'direct' }, storage);
    }
    return;
  }
  if (journey.phase === 'welcome' || journey.phase === 'discover' || journey.phase === 'server' || journey.phase === 'authorize') {
    saveSetupJourney({ phase: 'scan', hassUrl: origin, connectionMethod: 'direct' }, storage);
  }
}

function StandaloneGateInner({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('checking');

  const check = useCallback(async () => {
    const signedIn = await hasAppSession();
    if (signedIn) prepareJourneyAfterSignIn(window.localStorage, window.location.origin);
    setState(signedIn ? 'signed-in' : 'signed-out');
  }, []);

  useEffect(() => {
    void check();
    const onCleared = () => setState('signed-out');
    window.addEventListener(SESSION_CLEARED_EVENT, onCleared);
    return () => window.removeEventListener(SESSION_CLEARED_EVENT, onCleared);
  }, [check]);

  if (state === 'checking') return null;
  if (state === 'signed-out') return <StandaloneSignIn onSignedIn={() => void check()} />;
  return <>{children}</>;
}

/** Wraps the app; does nothing anywhere but on the installed app's address. */
export function StandaloneGate({ children }: { children: ReactNode }) {
  const [isStandalone] = useState(() => resolveRuntimeMode() === 'standalone');
  return isStandalone ? <StandaloneGateInner>{children}</StandaloneGateInner> : <>{children}</>;
}
