import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  buildHaOAuthAuthorizeUrl,
  clearHassAuthTokensStorage,
  exchangeHaOAuthCode,
  loadHassAuthTokensFromStorage,
  normalizeHassUrl,
  persistHaOAuthSession,
} from '../../../services/haLive';
import {
  resolveOAuthReturnPath,
  validateHaOAuthCallbackState,
  type HaOAuthStatePayload,
} from '../../../security/oauthState';
import type { HaConnectionStatus } from '../../../services/haConnectionState';
import { isPanelRuntime, resolveRuntimeMode } from '../../../services/runtimeMode';
import { createOAuthNonce } from './mainBoardNavigation';

const HA_OAUTH_CALLBACK_PARAM = 'ha_oauth_callback';
const HA_OAUTH_SESSION_STATE_KEY = 'ha.dashboard.oauth.state';

/**
 * Signing in to Home Assistant with OAuth for the direct connection: the
 * callback exchange, the reconnect with stored tokens, and the way back to the
 * connection setup. The panel bridge never needs any of it.
 *
 * Inside a frame none of it runs. The session in storage there belongs to the
 * page around the frame, or to Casa UI as a page of its own on the same
 * address: the frame does not read it, connect with it, replace it or delete
 * it, and it starts and finishes no sign-in of its own.
 */
export function useOAuthFlow({
  canUseBrowserRouteNavigation,
  haStatus,
  haUrl,
  setHaUrl,
  haToken,
  setHaToken,
  setHaRememberToken,
  connectHa,
  disconnectHa,
}: {
  canUseBrowserRouteNavigation: boolean;
  haStatus: HaConnectionStatus;
  haUrl: string;
  setHaUrl: (url: string) => void;
  haToken: string;
  setHaToken: (token: string) => void;
  setHaRememberToken: (remember: boolean) => void;
  connectHa: () => void | Promise<void>;
  disconnectHa: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [oauthFlowError, setOAuthFlowError] = useState<string | null>(null);
  const [isOAuthFlowBusy, setIsOAuthFlowBusy] = useState(false);
  const oauthExchangePromiseRef = useRef<ReturnType<typeof exchangeHaOAuthCode> | null>(null);
  const [pendingStoredOAuthReconnectUrl, setPendingStoredOAuthReconnectUrl] = useState<string | null>(null);

  // The redirect back from Home Assistant's authorize page.
  useEffect(() => {
    if (typeof window === 'undefined' || isPanelRuntime()) {
      return;
    }

    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get(HA_OAUTH_CALLBACK_PARAM) !== '1') {
      return;
    }

    const oauthError = currentUrl.searchParams.get('error');
    const oauthErrorDescription = currentUrl.searchParams.get('error_description');
    const oauthCode = currentUrl.searchParams.get('code');
    const receivedState = currentUrl.searchParams.get('state');
    const expectedState = window.sessionStorage.getItem(HA_OAUTH_SESSION_STATE_KEY);
    const stateValidation = validateHaOAuthCallbackState(receivedState, expectedState);
    const oauthState = stateValidation.ok ? stateValidation.payload : null;
    const returnPath = resolveOAuthReturnPath(oauthState?.returnTo);
    const cleanupUrl = () => {
      if (canUseBrowserRouteNavigation) {
        window.history.replaceState({}, '', returnPath);
        return;
      }
      currentUrl.searchParams.delete(HA_OAUTH_CALLBACK_PARAM);
      currentUrl.searchParams.delete('error');
      currentUrl.searchParams.delete('error_description');
      currentUrl.searchParams.delete('code');
      currentUrl.searchParams.delete('state');
      window.history.replaceState({}, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
    };

    if (!stateValidation.ok) {
      window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
      setOAuthFlowError(t('home.oauth.invalid'));
      cleanupUrl();
      return;
    }

    if (oauthError) {
      window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
      setOAuthFlowError(
        oauthErrorDescription?.trim() || t('surface.oauth.interrupted', { error: oauthError }),
      );
      cleanupUrl();
      return;
    }

    if (!oauthCode || !oauthState) {
      window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
      setOAuthFlowError(t('surface.oauth.invalidResponse'));
      cleanupUrl();
      return;
    }

    let cancelled = false;

    const runOAuthExchange = async () => {
      setIsOAuthFlowBusy(true);
      try {
        const exchangePromise =
          oauthExchangePromiseRef.current ??
          exchangeHaOAuthCode({
            hassUrl: oauthState.hassUrl,
            clientId: window.location.origin,
            code: oauthCode,
          });
        oauthExchangePromiseRef.current = exchangePromise;
        const oauthTokens = await exchangePromise;
        if (cancelled) {
          return;
        }
        window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
        persistHaOAuthSession({
          hassUrl: oauthState.hassUrl,
          clientId: window.location.origin,
          tokens: oauthTokens,
        });
        setOAuthFlowError(null);
        cleanupUrl();
        window.location.reload();
      } catch (error) {
        if (!cancelled) {
          window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
          setOAuthFlowError(error instanceof Error ? error.message : t('surface.oauth.failed'));
        }
      } finally {
        if (!cancelled) {
          oauthExchangePromiseRef.current = null;
          setIsOAuthFlowBusy(false);
          cleanupUrl();
        }
      }
    };

    void runOAuthExchange();

    return () => {
      cancelled = true;
    };
    // Runs once per page load, on the callback URL; the translator is read
    // for the messages of that one exchange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseBrowserRouteNavigation]);

  // Tokens stored by an earlier sign-in: point the connection at their server.
  useEffect(() => {
    if (isPanelRuntime()) {
      return;
    }
    if (haStatus !== 'disconnected') {
      return;
    }
    if (haToken.trim().length > 0) {
      return;
    }

    let cancelled = false;
    const tryOAuthAutoReconnect = async () => {
      const storedTokens = await loadHassAuthTokensFromStorage();
      if (!storedTokens) {
        return;
      }
      if (cancelled) {
        return;
      }
      const storedHassUrl = normalizeHassUrl(storedTokens.hassUrl);
      if (!storedHassUrl) {
        return;
      }
      setPendingStoredOAuthReconnectUrl(storedHassUrl);
      if (storedHassUrl !== normalizeHassUrl(haUrl)) {
        setHaUrl(storedHassUrl);
      }
    };

    void tryOAuthAutoReconnect();

    return () => {
      cancelled = true;
    };
  }, [haStatus, haToken, haUrl, setHaUrl]);

  // ...and connect once the address is that server's.
  useEffect(() => {
    if (!pendingStoredOAuthReconnectUrl || isPanelRuntime()) {
      return;
    }
    if (haStatus !== 'disconnected') {
      return;
    }
    if (haToken.trim().length > 0) {
      setPendingStoredOAuthReconnectUrl(null);
      return;
    }
    if (normalizeHassUrl(haUrl) !== pendingStoredOAuthReconnectUrl) {
      return;
    }
    void connectHa();
    setPendingStoredOAuthReconnectUrl(null);
  }, [connectHa, haStatus, haToken, haUrl, pendingStoredOAuthReconnectUrl]);

  const startHomeAssistantOAuth = async () => {
    if (typeof window === 'undefined' || isPanelRuntime()) {
      return;
    }

    if (resolveRuntimeMode() === 'standalone') {
      // The installed app signs in on its own screen, never on Home
      // Assistant's: forgetting the session brings that screen back.
      disconnectHa();
      clearHassAuthTokensStorage();
      return;
    }

    const normalizedUrl = normalizeHassUrl(haUrl);
    if (!normalizedUrl) {
      throw new Error(t('surface.oauth.missingUrl'));
    }

    const nonce = createOAuthNonce();
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set(HA_OAUTH_CALLBACK_PARAM, '1');
    currentUrl.searchParams.delete('code');
    currentUrl.searchParams.delete('state');
    currentUrl.searchParams.delete('error');
    currentUrl.searchParams.delete('error_description');

    const statePayload: HaOAuthStatePayload = {
      nonce,
      hassUrl: normalizedUrl,
      returnTo: `${window.location.pathname}${window.location.search}${window.location.hash}`,
      issuedAt: Date.now(),
    };
    const serializedState = JSON.stringify(statePayload);
    const authorizeUrl = buildHaOAuthAuthorizeUrl({
      hassUrl: normalizedUrl,
      clientId: window.location.origin,
      redirectUri: currentUrl.toString(),
      state: serializedState,
    });

    window.sessionStorage.setItem(HA_OAUTH_SESSION_STATE_KEY, serializedState);
    setOAuthFlowError(null);
    window.location.assign(authorizeUrl);
  };

  const returnToHomeAssistantConnection = () => {
    if (isPanelRuntime()) {
      // Nothing to sign in to from here, and nothing of this page's to
      // forget: the button tries the connection again, as Retry does.
      void connectHa();
      return;
    }
    disconnectHa();
    clearHassAuthTokensStorage();
    window.sessionStorage.removeItem(HA_OAUTH_SESSION_STATE_KEY);
    setPendingStoredOAuthReconnectUrl(null);
    setOAuthFlowError(null);
    setHaToken('');
    setHaRememberToken(false);
    // The installed app has one server, its own address: its sign-in screen
    // is already back, and the setup's address step has nothing to ask.
    if (resolveRuntimeMode() !== 'standalone') {
      navigate('/setup?reconnect=1');
    }
  };

  return {
    oauthFlowError,
    isOAuthFlowBusy,
    startHomeAssistantOAuth,
    returnToHomeAssistantConnection,
  };
}
