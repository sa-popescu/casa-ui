import { useCallback, useEffect, useRef, useState } from 'react';
import {
  callService as callHaService,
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
  mapHassEntitiesToMock,
  validateHassUrl,
  saveHassAuthTokensToStorage,
} from '../services/haLive';
import { createHaEntityStore } from '../services/haEntityStore';
import {
  HA_REGISTRY_EVENT_TYPES,
  HA_REGISTRY_KINDS,
  type HaRegistryKind,
} from '../services/haRegistryService';
import {
  classifyHaConnectionFailure,
  HA_CONNECTION_OFFLINE_DELAY_MS,
  HA_CONNECTION_WATCHDOG_INTERVAL_MS,
  HA_CONNECTION_WATCHDOG_TIMEOUT_MS,
  isHaAuthenticationFailure,
  type HaConnectionStatus,
} from '../services/haConnectionState';
import { useI18n } from '../i18n/I18nProvider';
import { DIRECT_TRANSPORT_CAPABILITIES } from '../services/haTransport';
import { isPanelRuntime } from '../services/runtimeMode';
import { isRecord } from '../utils/values';
import {
  HA_ENTITY_ID_PATTERN,
  MAX_BRIDGE_STATES,
  REQUEST_TIMEOUT_MS,
  validatePanelApiMessage,
  validatePanelRestRequest,
  validatePanelServiceRequest,
  type HaRestMethod,
} from './useHaPanelBridgeConnection';
import { useClientLogTransport } from './useClientLogTransport';

type Translate = ReturnType<typeof useI18n>['t'];

export type { HaConnectionStatus } from '../services/haConnectionState';

type HaLiveConnectionOptions = {
  url: string;
  token: string;
};

export type HaArea = {
  area_id: string;
  name: string;
  aliases?: string[];
  floor_id?: string | null;
  humidity_entity_id?: string | null;
  icon?: string | null;
  picture?: string;
  temperature_entity_id?: string | null;
};

// Coalesce noisy sensor streams. A dashboard does not benefit from repainting
// the whole canvas eight times per second, especially on large HA registries.
const HA_ENTITY_UPDATE_INTERVAL_MS = 250;

// A REST call renews an access token with less than this left. Home Assistant
// records a request with an expired token as a failed login before anything
// can be tried again, so the token is renewed ahead of time, not after.
const ACCESS_TOKEN_RENEWAL_MARGIN_MS = 60_000;

function parseAreaRegistryPayload(payload: unknown): HaArea[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => {
      const areaId = typeof entry.area_id === 'string' ? entry.area_id.trim() : '';
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const aliases = Array.isArray(entry.aliases)
        ? entry.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined;
      const floorId = typeof entry.floor_id === 'string' && entry.floor_id.trim().length > 0 ? entry.floor_id : null;
      const humidityEntityId =
        typeof entry.humidity_entity_id === 'string' && entry.humidity_entity_id.trim().length > 0
          ? entry.humidity_entity_id
          : null;
      const icon = typeof entry.icon === 'string' && entry.icon.trim().length > 0 ? entry.icon : null;
      const picture = typeof entry.picture === 'string' && entry.picture.trim().length > 0 ? entry.picture : undefined;
      const temperatureEntityId =
        typeof entry.temperature_entity_id === 'string' && entry.temperature_entity_id.trim().length > 0
          ? entry.temperature_entity_id
          : null;
      if (!areaId || !name) {
        return null;
      }
      const area: HaArea = {
        area_id: areaId,
        name,
      };
      if (aliases && aliases.length > 0) {
        area.aliases = aliases;
      }
      area.floor_id = floorId;
      area.humidity_entity_id = humidityEntityId;
      area.icon = icon;
      if (picture) {
        area.picture = picture;
      }
      area.temperature_entity_id = temperatureEntityId;
      return area;
    })
    .filter((entry): entry is HaArea => entry !== null);
}

// One Home Assistant event on this connection; refused where the connection
// cannot subscribe (an older library, a test double).
function subscribeConnectionEvent(connection: Connection, eventType: string, onEvent: () => void) {
  if (typeof connection.subscribeEvents !== 'function') {
    return Promise.reject(new Error('Event subscriptions are not available on this connection.'));
  }
  return connection.subscribeEvents(onEvent, eventType);
}

function toHaErrorMessage(error: unknown, t: Translate) {
  if (isHaAuthenticationFailure(error)) {
    return t('platform.connection.authRevoked');
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return t('platform.connection.failed');
}

/** A failed command: Home Assistant's message, and its code where it gave one. */
export type HaCommandError = Error & { code?: string | number };

// The websocket library does not reject a command with an Error. It hands on
// Home Assistant's own { code, message }, the same wrapped in a result when
// the socket closed under the command, or a bare number for a command that
// was still queued. Everything above reads Error.message, as it does behind
// the panel bridge, so all three become an Error here. The code stays on it
// for the callers that tell failures apart by it.
function toHaCommandError(rejection: unknown, t: Translate): HaCommandError {
  if (rejection instanceof Error) {
    return rejection;
  }
  const failure = isRecord(rejection) && isRecord(rejection.error) ? rejection.error : rejection;
  const details: Record<string, unknown> = isRecord(failure) ? failure : { code: failure };
  if (typeof details.code === 'number') {
    // The library's own numbers: the connection went before the answer came.
    return Object.assign(new Error(t('platform.connection.unavailable')), { code: details.code });
  }
  const text = typeof details.message === 'string' && details.message.trim() ? details.message : '';
  const error: HaCommandError = new Error(text || t('platform.connection.requestFailed'));
  if (isRecord(failure) && typeof failure.code === 'string') {
    error.code = failure.code;
  }
  return error;
}

// The answer did not come in time. The app stops waiting; Home Assistant may
// still carry the command out, exactly as behind the panel bridge.
class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

// `work`, given up on after the time the panel bridge gives a request. An
// answer that arrives later is dropped here, so it rejects nothing.
function withRequestTimeout<TResult>(work: Promise<TResult>, describeTimeout: () => string) {
  return new Promise<TResult>((resolve, reject) => {
    const timeoutId = globalThis.setTimeout(
      () => reject(new RequestTimeoutError(describeTimeout())),
      REQUEST_TIMEOUT_MS,
    );
    work.then(
      (value) => {
        globalThis.clearTimeout(timeoutId);
        resolve(value);
      },
      (failure: unknown) => {
        globalThis.clearTimeout(timeoutId);
        reject(failure);
      },
    );
  });
}

// Only a session Home Assistant issued can be renewed. A pasted token comes
// without a refresh token and is always sent as it is.
function isRenewableSession(auth: Auth) {
  return Boolean(auth.data.refresh_token);
}

function isAccessTokenDue(auth: Auth) {
  return auth.data.expires - Date.now() < ACCESS_TOKEN_RENEWAL_MARGIN_MS;
}

// The two rules the panel bridge applies to states before they reach the
// store: an entity id shaped domain.object_id with an object for a state, and
// no more of them than the bridge would accept. `null` is a snapshot refused
// whole. An object that needs no filtering is handed back as it is.
function acceptedEntities(entities: HassEntities): HassEntities | null {
  const entityIds = Object.keys(entities);
  if (entityIds.length > MAX_BRIDGE_STATES) {
    return null;
  }
  const isAccepted = (entityId: string) => HA_ENTITY_ID_PATTERN.test(entityId) && isRecord(entities[entityId]);
  if (entityIds.every(isAccepted)) {
    return entities;
  }
  return Object.fromEntries(entityIds.filter(isAccepted).map((entityId) => [entityId, entities[entityId]])) as HassEntities;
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

  const clearOfflineTimeout = useCallback(() => {
    if (offlineTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(offlineTimeoutRef.current);
    }
    offlineTimeoutRef.current = null;
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogIntervalRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(watchdogIntervalRef.current);
    }
    watchdogIntervalRef.current = null;
    watchdogInFlightRef.current = false;
  }, []);

  const clearPendingEntityUpdate = useCallback(() => {
    if (entityUpdateTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(entityUpdateTimeoutRef.current);
    }
    entityUpdateTimeoutRef.current = null;
    pendingEntitiesRef.current = null;
  }, []);

  const publishEntitySnapshot = useCallback((received: HassEntities, hassUrl: string) => {
    const accepted = acceptedEntities(received);
    if (!accepted && !snapshotRefusedRef.current) {
      snapshotRefusedRef.current = true;
      console.warn('[CasaUI:connection] snapshot refused: more entities than Casa UI accepts', {
        source: 'websocket',
        received: Object.keys(received).length,
        limit: MAX_BRIDGE_STATES,
      });
    }
    // A refused snapshot leaves an empty Home, as it does in the panel.
    const entities = accepted ?? {};
    const previousRawEntities = rawEntitiesRef.current;
    const changedEntities: HassEntities = {};
    let changed = false;

    Object.entries(entities).forEach(([entityId, entity]) => {
      if (previousRawEntities[entityId] === entity) {
        return;
      }
      changedEntities[entityId] = entity;
      changed = true;
    });
    const removedEntityIds = Object.keys(previousRawEntities).filter((entityId) => !(entityId in entities));
    if (removedEntityIds.length > 0) {
      changed = true;
    }

    rawEntitiesRef.current = entities;
    if (!changed) {
      return;
    }

    store.patch(mapHassEntitiesToMock(changedEntities, hassUrl, store.getRawSnapshot()), removedEntityIds);
  }, [store]);

  const queueEntitySnapshot = useCallback(
    (entities: HassEntities, hassUrl: string) => {
      pendingEntitiesRef.current = entities;
      if (entityUpdateTimeoutRef.current !== null) {
        return;
      }

      // Publish the initial HA snapshot immediately. Subsequent state_changed
      // bursts are coalesced so large installations cannot force a complete
      // dashboard render for every sensor event.
      if (Object.keys(rawEntitiesRef.current).length === 0) {
        const initialSnapshot = pendingEntitiesRef.current;
        pendingEntitiesRef.current = null;
        if (initialSnapshot) {
          publishEntitySnapshot(initialSnapshot, hassUrl);
        }
        return;
      }

      entityUpdateTimeoutRef.current = window.setTimeout(() => {
        entityUpdateTimeoutRef.current = null;
        const latestSnapshot = pendingEntitiesRef.current;
        pendingEntitiesRef.current = null;
        if (latestSnapshot) {
          publishEntitySnapshot(latestSnapshot, hassUrl);
        }
      }, HA_ENTITY_UPDATE_INTERVAL_MS);
    },
    [publishEntitySnapshot],
  );

  const stopRegistryEvents = useCallback(() => {
    registryUnsubscribesRef.current?.forEach((unsubscribe) => unsubscribe());
    registryUnsubscribesRef.current = null;
  }, []);

  // Home Assistant's registry events on this connection, for as long as
  // someone listens. The library renews them itself after a reconnect.
  const startRegistryEvents = useCallback((connection: Connection) => {
    if (registryUnsubscribesRef.current || registryListenersRef.current.size === 0) return;
    const unsubscribes: Array<() => void> = [];
    registryUnsubscribesRef.current = unsubscribes;
    HA_REGISTRY_KINDS.forEach((kind) => {
      void subscribeConnectionEvent(connection, HA_REGISTRY_EVENT_TYPES[kind], () => {
        registryListenersRef.current.forEach((listener) => listener(kind));
      })
        .then((unsubscribe) => {
          if (registryUnsubscribesRef.current === unsubscribes) {
            unsubscribes.push(() => void unsubscribe().catch(() => undefined));
          } else {
            void unsubscribe().catch(() => undefined);
          }
        })
        .catch((subscribeError: unknown) => {
          // A user Home Assistant does not let read this event; the registry
          // service keeps what it loaded.
          console.warn('[CasaUI:registry] event subscription refused', HA_REGISTRY_EVENT_TYPES[kind], subscribeError);
        });
    });
  }, []);

  const subscribeRegistryEvents = useCallback(
    (listener: (kind: HaRegistryKind) => void) => {
      registryListenersRef.current.add(listener);
      if (connectionRef.current) startRegistryEvents(connectionRef.current);
      return () => {
        registryListenersRef.current.delete(listener);
        if (registryListenersRef.current.size === 0) stopRegistryEvents();
      };
    },
    [startRegistryEvents, stopRegistryEvents],
  );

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

  const scheduleOfflineState = useCallback(() => {
    clearOfflineTimeout();
    if (typeof window === 'undefined') {
      updateStatus('offline');
      return;
    }
    offlineTimeoutRef.current = window.setTimeout(() => {
      offlineTimeoutRef.current = null;
      if (statusRef.current === 'reconnecting') {
        updateStatus('offline');
        setError(t('platform.connection.offline'));
      }
    }, HA_CONNECTION_OFFLINE_DELAY_MS);
  }, [clearOfflineTimeout, t, updateStatus]);

  const markTransientDisconnection = useCallback((reason: string) => {
    if (manualDisconnectRef.current || statusRef.current === 'reauth_required') {
      return;
    }
    console.info('[CasaUI:connection]', {
      source: 'websocket',
      event: 'disconnected',
      reason,
      previousStatus: statusRef.current,
      at: new Date().toISOString(),
    });
    clearWatchdog();
    updateStatus('reconnecting');
    setError(t('platform.connection.reconnecting'));
    scheduleOfflineState();
  }, [clearWatchdog, scheduleOfflineState, t, updateStatus]);

  const startWatchdog = useCallback((connection: Connection) => {
    clearWatchdog();
    if (typeof window === 'undefined') {
      return;
    }
    watchdogIntervalRef.current = window.setInterval(() => {
      if (
        watchdogInFlightRef.current ||
        connectionRef.current !== connection ||
        statusRef.current !== 'connected'
      ) {
        return;
      }
      watchdogInFlightRef.current = true;
      let timeoutId: number | null = null;
      const timeout = new Promise<false>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(false), HA_CONNECTION_WATCHDOG_TIMEOUT_MS);
      });
      void Promise.race([
        connection.ping().then(() => true, () => false),
        timeout,
      ]).then((alive) => {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
        watchdogInFlightRef.current = false;
        if (!alive && connectionRef.current === connection) {
          markTransientDisconnection('watchdog-ping-timeout');
          connection.reconnect(true);
        }
      });
    }, HA_CONNECTION_WATCHDOG_INTERVAL_MS);
  }, [clearWatchdog, markTransientDisconnection]);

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

  // callService and callApi pass the gate the panel bridge applies before a
  // request leaves the app, so this connection sends nothing the panel would
  // refuse. The hook's own messages (the entity subscription, registry events,
  // the area list, the watchdog's ping) are written here and do not pass it.
  const callService = useCallback(
    async (domain: string, service: string, serviceData: Record<string, unknown>) => {
      if (!validatePanelServiceRequest(domain, service, serviceData)) {
        setError(t('platform.connection.serviceRequestInvalid'));
        return false;
      }
      if (
        statusRef.current !== 'connected' ||
        !connectionRef.current ||
        !connectionRef.current.connected
      ) {
        setError(t('platform.connection.unavailable'));
        return false;
      }

      try {
        await withRequestTimeout(
          callHaService(connectionRef.current, domain, service, serviceData),
          () => t('platform.bridge.requestTimeout'),
        );
        setError(null);
        return true;
      } catch (err) {
        if (err instanceof RequestTimeoutError) {
          // Sent, not yet answered: the device state will confirm it or not.
          return true;
        }
        setError(toHaCommandError(err, t).message);
        return false;
      }
    },
    [t],
  );

  const callApi = useCallback(
    async <TResponse = unknown>(
      message: Record<string, unknown>,
      options?: { reportError?: boolean; throwOnError?: boolean },
    ) => {
      if (!validatePanelApiMessage(message)) {
        const validationError = new Error(t('platform.connection.requestTypeNotAllowed'));
        if (options?.reportError !== false) {
          setError(validationError.message);
        }
        if (options?.throwOnError) {
          throw validationError;
        }
        return null;
      }
      if (
        statusRef.current !== 'connected' ||
        !connectionRef.current ||
        !connectionRef.current.connected
      ) {
        const connectionError = new Error(t('platform.connection.unavailable'));
        if (options?.reportError !== false) {
          setError(connectionError.message);
        }
        if (options?.throwOnError) {
          throw connectionError;
        }
        return null;
      }

      try {
        const response = await withRequestTimeout(
          connectionRef.current.sendMessagePromise<TResponse>(message as never),
          () => t('platform.bridge.requestTimeout'),
        );
        if (options?.reportError !== false) {
          setError(null);
        }
        return response;
      } catch (err) {
        const commandError = toHaCommandError(err, t);
        if (options?.reportError !== false) {
          setError(commandError.message);
        }
        if (options?.throwOnError) {
          throw commandError;
        }
        return null;
      }
    },
    [t],
  );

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
