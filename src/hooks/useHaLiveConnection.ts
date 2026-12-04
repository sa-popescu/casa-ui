import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createConnection,
  createLongLivedTokenAuth,
  getAuth,
  subscribeEntities,
  type Auth,
  type Connection,
} from 'home-assistant-js-websocket';
import type { HassEntities } from 'home-assistant-js-websocket';
import {
  clearHassAuthTokensStorage,
  loadHassAuthTokensFromStorage,
  validateHassUrl,
  saveHassAuthTokensToStorage,
} from '../services/haLive';
import { parseAreaRegistryPayload, type HaArea } from '../services/haAreas';
import { createHaEntityStore } from '../services/haEntityStore';
import { HA_REGISTRY_EVENT_TYPES, type HaRegistryKind } from '../services/haRegistryService';
import {
  classifyHaConnectionFailure,
  isHaAuthenticationFailure,
  type HaConnectionStatus,
} from '../services/haConnectionState';
import { useI18n } from '../i18n/I18nProvider';
import { DIRECT_TRANSPORT_CAPABILITIES } from '../services/haTransport';
import { isPanelRuntime } from '../services/runtimeMode';
import { REQUEST_TIMEOUT_MS, type HaRestMethod } from '../services/panelBridgePayloads';
import { validatePanelRestRequest } from '../services/panelBridgeAllowList';
import { useClientLogTransport } from './useClientLogTransport';
import { RequestTimeoutError, toHaErrorMessage } from './liveConnection/commandErrors';
import { useConnectionWatchdog } from './liveConnection/useConnectionWatchdog';
import { useEntitySnapshots } from './liveConnection/useEntitySnapshots';
import { useLiveCommands } from './liveConnection/useLiveCommands';
import { useResumeProbe } from './liveConnection/useResumeProbe';
import { subscribeConnectionEvent, useRegistryEvents } from './liveConnection/useRegistryEvents';

export type { HaConnectionStatus } from '../services/haConnectionState';
export type { HaCommandError } from './liveConnection/commandErrors';

type HaLiveConnectionOptions = {
  url: string;
  token: string;
};

// A REST call renews an access token with less than this left. Home Assistant
// records a request with an expired token as a failed login before anything
// can be tried again, so the token is renewed ahead of time, not after.
const ACCESS_TOKEN_RENEWAL_MARGIN_MS = 60_000;

// Only a session Home Assistant issued can be renewed. A pasted token comes
// without a refresh token and is always sent as it is.
function isRenewableSession(auth: Auth) {
  return Boolean(auth.data.refresh_token);
}

function isAccessTokenDue(auth: Auth) {
  return auth.data.expires - Date.now() < ACCESS_TOKEN_RENEWAL_MARGIN_MS;
}

export function useHaLiveConnection({ url, token }: HaLiveConnectionOptions) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<HaConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  // States go to the store, as with the panel bridge (see haEntityStore.ts).
  const [store] = useState(createHaEntityStore);
  const [haAreas, setHaAreas] = useState<HaArea[]>([]);
  const connectionRef = useRef<Connection | null>(null);
  // Who wants to hear about registry changes, and the event subscriptions on
  // the current connection that serve them.
  const registryListenersRef = useRef<Set<(kind: HaRegistryKind) => void>>(new Set());
  const registryUnsubscribesRef = useRef<Array<() => void> | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const rawEntitiesRef = useRef<HassEntities>({});
  const pendingEntitiesRef = useRef<HassEntities | null>(null);
  const entityUpdateTimeoutRef = useRef<number | null>(null);
  // Set once a snapshot was refused for its size, so the console says it once.
  const snapshotRefusedRef = useRef(false);
  // Renewals of an access token under way, so REST calls that find it due at
  // the same moment share one request to Home Assistant.
  const renewalsRef = useRef(new WeakMap<Auth, Promise<void>>());
  // Sessions Home Assistant refused to renew. Each further attempt would be
  // one more failed login in its log, so none is made.
  const refusedSessionsRef = useRef(new WeakSet<Auth>());
  const statusRef = useRef<HaConnectionStatus>('disconnected');
  const manualDisconnectRef = useRef(false);
  // Bumped by every connect() call. A call whose generation is stale lost a
  // race with a newer one and must close the connection it just opened
  // rather than overwrite the refs and orphan the live socket.
  const connectGenerationRef = useRef(0);
  const removeConnectionListenersRef = useRef<(() => void) | null>(null);
  const offlineTimeoutRef = useRef<number | null>(null);
  const watchdogIntervalRef = useRef<number | null>(null);
  const watchdogInFlightRef = useRef(false);

  const updateStatus = useCallback((nextStatus: HaConnectionStatus) => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const { clearOfflineTimeout, clearWatchdog, markTransientDisconnection, probeConnection, startWatchdog } = useConnectionWatchdog({
    connectionRef,
    statusRef,
    manualDisconnectRef,
    offlineTimeoutRef,
    watchdogIntervalRef,
    watchdogInFlightRef,
    updateStatus,
    setError,
    t,
  });
  const { clearPendingEntityUpdate, queueEntitySnapshot } = useEntitySnapshots({
    store,
    rawEntitiesRef,
    pendingEntitiesRef,
    entityUpdateTimeoutRef,
    snapshotRefusedRef,
  });
  const { startRegistryEvents, stopRegistryEvents, subscribeRegistryEvents } = useRegistryEvents({
    connectionRef,
    registryListenersRef,
    registryUnsubscribesRef,
  });

  const teardownConnection = useCallback((clearSnapshots: boolean) => {
    clearOfflineTimeout();
    clearWatchdog();
    clearPendingEntityUpdate();
    stopRegistryEvents();
    removeConnectionListenersRef.current?.();
    removeConnectionListenersRef.current = null;
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    connectionRef.current?.close();
    connectionRef.current = null;
    snapshotRefusedRef.current = false;
    if (clearSnapshots) {
      store.clear();
      setHaAreas([]);
      rawEntitiesRef.current = {};
    }
  }, [clearOfflineTimeout, clearPendingEntityUpdate, clearWatchdog, stopRegistryEvents, store]);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    teardownConnection(true);
    updateStatus('disconnected_by_user');
    setError(null);
  }, [teardownConnection, updateStatus]);

  const connect = useCallback(async () => {
    const generation = connectGenerationRef.current + 1;
    connectGenerationRef.current = generation;
    const isStale = () => connectGenerationRef.current !== generation;
    const urlValidation = validateHassUrl(url, locale);
    const hassUrl = urlValidation.ok ? urlValidation.url : '';
    const tokenValue = token.trim();

    if (!hassUrl) {
      setStatus('error');
      setError(urlValidation.ok === false ? urlValidation.error : t('platform.haLive.urlInvalid'));
      return;
    }

    // Inside a frame the session in storage is not this page's to use: it
    // belongs to the page around it, or to Casa UI as a page of its own on
    // the same address. Without a pasted token there is nothing to connect
    // with, and getAuth would either read that session or send the frame off
    // to sign in.
    if (!tokenValue && isPanelRuntime()) {
      updateStatus('error');
      setError(t('platform.connection.unavailable'));
      return;
    }
    // The stored session is forgotten only by a connection that was built
    // from it. A pasted token that stopped working says nothing about it.
    const mayForgetStoredSession = () => !tokenValue && !isPanelRuntime();

    manualDisconnectRef.current = false;
    teardownConnection(false);
    updateStatus('connecting');
    setError(null);

    try {
      const auth = tokenValue
        ? createLongLivedTokenAuth(hassUrl, tokenValue)
        : await getAuth({
            hassUrl,
            clientId: typeof window !== 'undefined' ? window.location.origin : null,
            saveTokens: saveHassAuthTokensToStorage,
            loadTokens: loadHassAuthTokensFromStorage,
            limitHassInstance: true,
          });
      const connection = await createConnection({ auth, setupRetry: 2 });
      if (manualDisconnectRef.current || isStale()) {
        connection.close();
        return;
      }

      const handleReady = () => {
        if (connectionRef.current !== connection || manualDisconnectRef.current) {
          return;
        }
        if (statusRef.current === 'reconnecting' || statusRef.current === 'offline') {
          console.info('[CasaUI:connection]', {
            source: 'websocket',
            event: 'connected',
            reason: 'ready',
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        clearOfflineTimeout();
        updateStatus('connected');
        setError(null);
        startWatchdog(connection);
      };
      const handleDisconnected = () => {
        if (connectionRef.current === connection) {
          markTransientDisconnection('disconnected-event');
        }
      };
      const handleReconnectError = (_connection: Connection, eventData?: unknown) => {
        if (connectionRef.current !== connection) {
          return;
        }
        if (isHaAuthenticationFailure(eventData)) {
          clearOfflineTimeout();
          clearWatchdog();
          if (mayForgetStoredSession()) {
            clearHassAuthTokensStorage();
          }
          updateStatus('reauth_required');
          setError(t('platform.connection.sessionExpired'));
          return;
        }
        markTransientDisconnection('reconnect-error');
      };

      connection.addEventListener('ready', handleReady);
      connection.addEventListener('disconnected', handleDisconnected);
      connection.addEventListener('reconnect-error', handleReconnectError);
      removeConnectionListenersRef.current = () => {
        connection.removeEventListener('ready', handleReady);
        connection.removeEventListener('disconnected', handleDisconnected);
        connection.removeEventListener('reconnect-error', handleReconnectError);
      };

      const unsubscribe = subscribeEntities(connection, (entities: HassEntities) => {
        queueEntitySnapshot(entities, hassUrl);
      });

      if (manualDisconnectRef.current || isStale()) {
        unsubscribe();
        removeConnectionListenersRef.current?.();
        removeConnectionListenersRef.current = null;
        connection.close();
        return;
      }

      connectionRef.current = connection;
      unsubscribeRef.current = unsubscribe;
      clearOfflineTimeout();
      updateStatus('connected');
      startWatchdog(connection);

      startRegistryEvents(connection);

      // The entity subscription is the actual connection boundary. Registry
      // reads are optional and can be unavailable to limited HA users; they
      // must not downgrade an authenticated, working connection to an error.
      const loadAreas = () =>
        connection
          .sendMessagePromise<unknown>({ type: 'config/area_registry/list' })
          .then((areaRegistry) => {
            if (connectionRef.current === connection) {
              setHaAreas(parseAreaRegistryPayload(areaRegistry));
            }
          })
          .catch(() => {
            if (connectionRef.current === connection) {
              setHaAreas([]);
            }
          });
      void loadAreas();
      // Areas follow renames and deletions, as they do through the panel.
      void subscribeConnectionEvent(connection, HA_REGISTRY_EVENT_TYPES.area, () => void loadAreas())
        .then((unsubscribeAreas) => {
          const removeListeners = removeConnectionListenersRef.current;
          if (connectionRef.current !== connection) {
            void unsubscribeAreas().catch(() => undefined);
            return;
          }
          removeConnectionListenersRef.current = () => {
            removeListeners?.();
            void unsubscribeAreas().catch(() => undefined);
          };
        })
        .catch(() => undefined);
    } catch (err) {
      if (manualDisconnectRef.current) {
        return;
      }
      const failureStatus = classifyHaConnectionFailure(err);
      if (failureStatus === 'reauth_required' && mayForgetStoredSession()) {
        clearHassAuthTokensStorage();
      }
      updateStatus(failureStatus);
      setError(toHaErrorMessage(err, t));
      setHaAreas([]);
    }
  }, [clearOfflineTimeout, clearWatchdog, locale, markTransientDisconnection, queueEntitySnapshot, startRegistryEvents, startWatchdog, t, teardownConnection, token, updateStatus, url]);

  const { callService, callApi } = useLiveCommands({ connectionRef, statusRef, setError, t });

  // A new access token for a session, asked for once however many REST calls
  // find it due together. A session Home Assistant refuses to renew is
  // remembered and not asked about again. Nothing here ends the session: the
  // stored tokens and the status are left to the socket, which meets the same
  // refusal on its next reconnect and then asks the user to sign in.
  const renewAccessToken = useCallback(
    (auth: Auth) => {
      if (refusedSessionsRef.current.has(auth)) {
        return Promise.reject(new Error(t('platform.connection.sessionExpired')));
      }
      const underWay = renewalsRef.current.get(auth);
      if (underWay) {
        return underWay;
      }
      const renewal = auth
        .refreshAccessToken()
        .catch((renewalError: unknown) => {
          if (isHaAuthenticationFailure(renewalError)) {
            refusedSessionsRef.current.add(auth);
            throw new Error(t('platform.connection.sessionExpired'));
          }
          throw new Error(
            renewalError instanceof Error && renewalError.message.trim()
              ? renewalError.message.trim()
              : t('platform.connection.requestFailed'),
          );
        })
        .finally(() => {
          renewalsRef.current.delete(auth);
        });
      renewalsRef.current.set(auth, renewal);
      return renewal;
    },
    [t],
  );

  // Same allow-list as the panel bridge, applied before the request leaves the
  // app, so the direct connection cannot reach a path the iframe could not.
  const callRest = useCallback(
    async <TResponse = unknown,>(method: HaRestMethod, path: string, data?: Record<string, unknown>) => {
      if (!validatePanelRestRequest(method, path, data)) {
        throw new Error(t('platform.bridge.restRequestNotAllowed'));
      }
      const connection = connectionRef.current;
      if (statusRef.current !== 'connected' || !connection || !connection.connected) {
        throw new Error(t('platform.connection.unavailable'));
      }
      const auth = connection.options.auth;
      const baseUrl = auth?.data?.hassUrl ? auth.data.hassUrl.replace(/\/+$/, '') : '';
      if (!auth || !baseUrl || !auth.accessToken) {
        throw new Error(t('platform.connection.unavailable'));
      }

      // One limit for the whole request, the time the panel bridge gives one:
      // a renewal of the token and a second try are inside it. Past it the
      // fetch is aborted, whether it was still sending or reading.
      const deadline = new AbortController();
      const timeoutId = globalThis.setTimeout(() => deadline.abort(), REQUEST_TIMEOUT_MS);
      const timedOut = new Promise<never>((_resolve, reject) => {
        deadline.signal.addEventListener('abort', () => {
          reject(new RequestTimeoutError(t('platform.bridge.requestTimeout')));
        });
      });

      // The token is read for each try, so a second one carries the renewed token.
      const send = async () => {
        const headers: Record<string, string> = { Authorization: `Bearer ${auth.accessToken}` };
        if (method === 'POST') {
          headers['Content-Type'] = 'application/json';
        }
        try {
          return await fetch(`${baseUrl}/api/${path}`, {
            method,
            headers,
            body: method === 'POST' ? JSON.stringify(data) : undefined,
            signal: deadline.signal,
          });
        } catch (networkError) {
          throw new Error(
            networkError instanceof Error && networkError.message.trim()
              ? networkError.message.trim()
              : t('platform.connection.requestFailed'),
          );
        }
      };

      const request = async () => {
        // At most one renewal per call: ahead of time when the token is about
        // to expire, or after a 401 when it was not. A 401 that follows a
        // renewal is the answer.
        let renewed = false;
        const renew = async () => {
          renewed = true;
          await renewAccessToken(auth);
        };
        const renewable = isRenewableSession(auth);
        if (renewable && (isAccessTokenDue(auth) || refusedSessionsRef.current.has(auth))) {
          await renew();
        }
        let response = await send();
        if (response.status === 401 && renewable && !renewed) {
          await renew();
          response = await send();
        }

        let payload: unknown = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }

        if (!response.ok) {
          const message =
            payload && typeof payload === 'object' && typeof (payload as { message?: unknown }).message === 'string'
              ? (payload as { message: string }).message.trim()
              : '';
          throw new Error(message || `HTTP ${response.status}`);
        }

        return payload as TResponse;
      };

      try {
        return await Promise.race([request(), timedOut]);
      } finally {
        globalThis.clearTimeout(timeoutId);
      }
    },
    [renewAccessToken, t],
  );

  // Back in the foreground or online: the socket is asked at once (see useResumeProbe.ts).
  useResumeProbe({ connectionRef, statusRef, manualDisconnectRef, probeConnection });

  useEffect(() => () => {
    manualDisconnectRef.current = true;
    teardownConnection(false);
  }, [teardownConnection]);

  // Client error reports travel over this socket while it is up (outside the
  // Home Assistant panel; inside it the bridge carries them).
  useClientLogTransport({ source: 'websocket', status, enabled: true, callApi });

  return {
    kind: 'direct' as const,
    capabilities: DIRECT_TRANSPORT_CAPABILITIES,
    status,
    error,
    store,
    haAreas,
    // The websocket delivers Home Assistant's registry events directly.
    supportsRegistryEvents: true,
    subscribeRegistryEvents,
    connect,
    disconnect,
    callService,
    callApi,
    callRest,
  };
}
