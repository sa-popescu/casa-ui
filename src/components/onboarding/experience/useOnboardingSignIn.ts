// Signing in to Home Assistant from the setup on a page of its own: the
// address typed in the connection step, the start of the OAuth sign-in, the
// way back from it, and forgetting the stored session when the user goes back
// to the connection. This is the setup's one file that reads or writes the
// session and the address kept in storage, so it is the one the token surface
// contract names for the setup (scripts/token-surface-contract.mjs).
//
// Inside a frame no sign-in is started or finished and the stored session is
// left alone: the frame's way in is the page around it.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildHaOAuthAuthorizeUrl,
  clearHassAuthTokensStorage,
  exchangeHaOAuthCode,
  loadHaLiveConfig,
  persistHaOAuthSession,
  saveHaLiveConfig,
  validateHassUrl,
} from '../../../services/haLive';
import type { SetupJourney } from '../../../services/setupJourney';
import {
  resolveOAuthReturnPath,
  validateHaOAuthCallbackState,
  type HaOAuthStatePayload,
} from '../../../security/oauthState';
import type { OnboardingTranslator } from '../useOnboardingTranslator';
import { persistJourney } from './persistJourney';

const HA_OAUTH_CALLBACK_PARAM = 'ha_oauth_callback';
const HA_OAUTH_SESSION_STATE_KEY = 'ha.dashboard.oauth.state';

function createOAuthNonce() {
  if (window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function useOnboardingSignIn({
  journey,
  isEmbedded,
  forceConfiguration,
  navigateInsideApp,
  onJourneyChange,
  ot,
}: {
  journey: SetupJourney;
  isEmbedded: boolean;
  forceConfiguration: boolean;
  navigateInsideApp: (path: string) => void;
  onJourneyChange: (journey: SetupJourney) => void;
  ot: OnboardingTranslator;
}) {
  const initialConfig = useMemo(loadHaLiveConfig, []);
  const [hassUrl, setHassUrl] = useState(journey.hassUrl || initialConfig.url);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const oauthExchangePromiseRef = useRef<ReturnType<typeof exchangeHaOAuthCode> | null>(null);

  useEffect(() => {
    // The way back from a sign-in is never finished inside a frame.
    if (isEmbedded) return;
    const callbackUrl = new URL(window.location.href);
    if (callbackUrl.searchParams.get(HA_OAUTH_CALLBACK_PARAM) !== '1') return;
    const code = callbackUrl.searchParams.get('code');
    const receivedState = callbackUrl.searchParams.get('state');
    const expectedState = window.sessionStorage.getItem(HA_OAUTH_SESSION_STATE_KEY);
    const validation = validateHaOAuthCallbackState(receivedState, expectedState);
    const cleanup = (path = '/setup') => {
      window.history.replaceState({}, '', path);
    };

    if (!validation.ok || !code) {
      window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
      setFlowError(ot('connection.error.oauthState'));
      cleanup();
      return;
    }

    let cancelled = false;
    const exchange = async () => {
      try {
        const promise = oauthExchangePromiseRef.current ?? exchangeHaOAuthCode({
          hassUrl: validation.payload.hassUrl,
          clientId: window.location.origin,
          code,
        });
        oauthExchangePromiseRef.current = promise;
        const tokens = await promise;
        if (cancelled) return;
        persistHaOAuthSession({ hassUrl: validation.payload.hassUrl, clientId: window.location.origin, tokens });
        window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
        setHassUrl(validation.payload.hassUrl);
        setFlowError(null);
        const returnPath = resolveOAuthReturnPath(validation.payload.returnTo);
        if (returnPath !== '/setup') {
          persistJourney({
            phase: 'done',
            hassUrl: validation.payload.hassUrl,
            connectionMethod: 'direct',
          }, onJourneyChange);
          cleanup(returnPath);
          navigateInsideApp(returnPath);
          return;
        }
        persistJourney({
          phase: 'scan',
          hassUrl: validation.payload.hassUrl,
          connectionMethod: 'direct',
        }, onJourneyChange);
        cleanup();
      } catch {
        if (!cancelled) {
          window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
          setFlowError(ot('connection.error.oauth'));
          persistJourney({
            phase: 'server',
            hassUrl: validation.payload.hassUrl,
            connectionMethod: 'direct',
          }, onJourneyChange);
          cleanup();
        }
      }
    };
    void exchange();
    return () => { cancelled = true; };
  }, [isEmbedded, navigateInsideApp, onJourneyChange, ot]);

  const startOAuth = () => {
    if (isEmbedded) return;
    const validation = validateHassUrl(hassUrl);
    if (validation.ok === false) {
      const errorKey = validation.error.includes('obbligatorio')
        ? 'connection.error.required'
        : validation.error.includes('completo')
          ? 'connection.error.complete'
          : validation.error.includes('http o https')
            ? 'connection.error.protocol'
            : validation.error.includes('credenziali')
              ? 'connection.error.credentials'
              : validation.error.includes('query')
                ? 'connection.error.query'
                : 'connection.error.https';
      setUrlError(ot(errorKey));
      return;
    }
    const normalizedUrl = validation.url;
    const state: HaOAuthStatePayload = {
      nonce: createOAuthNonce(),
      hassUrl: normalizedUrl,
      returnTo: forceConfiguration ? '/home' : '/setup',
      issuedAt: Date.now(),
    };
    const serializedState = JSON.stringify(state);
    const callbackUrl = new URL('/setup', window.location.origin);
    callbackUrl.searchParams.set(HA_OAUTH_CALLBACK_PARAM, '1');
    saveHaLiveConfig({ url: normalizedUrl, token: '', rememberToken: false });
    persistJourney({
      phase: 'authorize',
      hassUrl: normalizedUrl,
      connectionMethod: 'direct',
    }, onJourneyChange);
    window.sessionStorage.setItem(HA_OAUTH_SESSION_STATE_KEY, serializedState);
    window.location.assign(buildHaOAuthAuthorizeUrl({
      hassUrl: normalizedUrl,
      clientId: window.location.origin,
      redirectUri: callbackUrl.toString(),
      state: serializedState,
    }));
  };

  const changeHassUrl = (value: string) => {
    setHassUrl(value);
    setUrlError(null);
    setFlowError(null);
  };

  const clearErrors = () => {
    setFlowError(null);
    setUrlError(null);
  };

  // Called by "back to the connection" on a page of its own only: the stored
  // session, the pending sign-in's state and the last code exchange are
  // forgotten, so the next sign-in starts afresh.
  const forgetStoredSession = () => {
    clearHassAuthTokensStorage();
    window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
    oauthExchangePromiseRef.current = null;
  };

  return {
    hassUrl,
    setHassUrl,
    /** The connection step's error: the typed address's own first, else the sign-in's. */
    error: urlError || flowError,
    startOAuth,
    changeHassUrl,
    clearErrors,
    forgetStoredSession,
  };
}

export type OnboardingSignIn = ReturnType<typeof useOnboardingSignIn>;
