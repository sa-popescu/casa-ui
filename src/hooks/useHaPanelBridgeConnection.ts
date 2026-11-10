import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { HassEntities } from 'home-assistant-js-websocket';
import { mapHassEntities } from '../services/haEntityMapping';
import { normalizeHassUrl } from '../services/haLive';
import { createHaEntityStore } from '../services/haEntityStore';
import { type HaRegistryKind } from '../services/haRegistryService';
import { useI18n } from '../i18n/I18nProvider';
import { panelTransportCapabilities } from '../services/haTransport';
import type { HaArea } from '../services/haAreas';
import type { HaConnectionStatus } from './useHaLiveConnection';
import { useClientLogTransport } from './useClientLogTransport';
import { isRecord } from '../utils/values';

import { HaPanelPayloadBase, HaPanelContextPayload, HaPanelSnapshotPayload, HaPanelStateChangedPayload, HaPanelStatesChangedPayload, HaPanelCallServiceResultPayload, HaPanelCallApiResultPayload, HaPanelCallRestResultPayload, HaPanelRegistryUpdatedPayload, HaRestMethod, PendingRequestRecord, REQUEST_TIMEOUT_MS, BRIDGE_HEARTBEAT_INTERVAL_MS, HA_ENTITY_ID_PATTERN, MAX_BRIDGE_STATES, parsePanelRegistryEventKinds, parsePanelBridgeCapabilities, parsePanelLocale, toObjectMap, BridgeRequestTimeoutError, createRequestId } from '../services/panelBridgePayloads';
import { parseAreaRegistryPayload } from '../services/haAreas';
import {
  validatePanelRestRequest,
  resolvePanelBridgeHeartbeatStatus,
  isValidPanelRequestId,
  validatePanelServiceRequest,
  validatePanelApiMessage,
} from '../services/panelBridgeAllowList';

export function useHaPanelBridgeConnection() {
  const { t } = useI18n();
  // Messages are translated through a ref: the catalogs load after the first
  // paint, and a new `t` must not rebuild the bridge's callbacks or reject the
  // requests in flight.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [status, setStatus] = useState<HaConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  // Home Assistant's states go to the store, never to React state: a change
  // reaches the components that show that entity and nothing else.
  const [store] = useState(createHaEntityStore);
  const [haAreas, setHaAreas] = useState<HaArea[]>([]);
  const [isManagedByParent, setIsManagedByParent] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [bridgeProtocolVersion, setBridgeProtocolVersion] = useState<number | null>(null);
  const [bridgeCapabilities, setBridgeCapabilities] = useState<string[]>([]);
  const [locale, setLocale] = useState<string | null>(null);
  const hassUrlRef = useRef<string>(typeof window !== 'undefined' ? window.location.origin : '');
  const pendingRequestsRef = useRef<Map<string, PendingRequestRecord>>(new Map());
  const lastBridgeMessageAtRef = useRef(Date.now());
  // Read by the request gate: a command queued behind a render must see the
  // status as it is now, not as it was when the callback was created.
  const statusRef = useRef<HaConnectionStatus>('disconnected');
  statusRef.current = status;
  const capabilitiesRef = useRef<string[]>([]);
  capabilitiesRef.current = bridgeCapabilities;
  const registryListenersRef = useRef<Set<(kind: HaRegistryKind) => void>>(new Set());

  const isInIframe = useMemo(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.parent !== window;
  }, []);

  const postToParent = useCallback((payload: Record<string, unknown>) => {
    if (typeof window === 'undefined') {
      return false;
    }
    if (window.parent === window) {
      return false;
    }
    window.parent.postMessage(payload, window.location.origin);
    return true;
  }, []);

  const rejectPendingRequest = useCallback((requestId: string, reason: Error) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.reject(reason);
  }, []);

  const resolvePendingRequest = useCallback((requestId: string, payload: unknown) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.resolve(payload);
  }, []);

  const sendRequest = useCallback(
    <TResponse = unknown,>(
      type: 'ha-panel-call-service' | 'ha-panel-call-api' | 'ha-panel-call-rest',
      payload: Record<string, unknown>,
    ) => {
      if (!isInIframe || !isManagedByParent || isPaused || statusRef.current !== 'connected') {
        return Promise.reject(new Error(tRef.current('platform.bridge.unavailable')));
      }
      const validPayload = type === 'ha-panel-call-service'
        ? validatePanelServiceRequest(payload.domain, payload.service, payload.serviceData)
        : type === 'ha-panel-call-rest'
          ? validatePanelRestRequest(payload.method, payload.path, payload.data)
          : validatePanelApiMessage(payload.message);
      if (!validPayload) {
        return Promise.reject(new Error(tRef.current('platform.bridge.requestRejected')));
      }

      const requestId = createRequestId(type);
      return new Promise<TResponse>((resolve, reject) => {
        const timeoutId = globalThis.setTimeout(() => {
          rejectPendingRequest(requestId, new BridgeRequestTimeoutError(tRef.current('platform.bridge.requestTimeout')));
        }, REQUEST_TIMEOUT_MS);
        pendingRequestsRef.current.set(requestId, {
          resolve: (value) => resolve(value as TResponse),
          reject,
          timeoutId,
        });

        const posted = postToParent({
          type,
          requestId,
          ...payload,
        });
        if (!posted) {
          rejectPendingRequest(requestId, new Error(tRef.current('platform.bridge.postFailed')));
        }
      });
    },
    [isInIframe, isManagedByParent, isPaused, postToParent, rejectPendingRequest],
  );

  const applySnapshot = useCallback((payload: HaPanelSnapshotPayload) => {
    const urlCandidate = typeof payload.hassUrl === 'string' ? normalizeHassUrl(payload.hassUrl) : '';
    if (urlCandidate) {
      hassUrlRef.current = urlCandidate;
    }

    const stateMap = toObjectMap(payload.states);
    if (stateMap) {
      // Every entity is mapped again, and the store keeps the object of each
      // one that did not change, so a resync wakes nothing up for them.
      store.replace(
        mapHassEntities(stateMap as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot()),
      );
    }

    if (payload.areas !== undefined) {
      setHaAreas(parseAreaRegistryPayload(payload.areas));
    }
  }, [store]);

  const applyStateChanged = useCallback((payload: HaPanelStateChangedPayload) => {
    const entityId = typeof payload.entityId === 'string' ? payload.entityId.trim() : '';
    if (!HA_ENTITY_ID_PATTERN.test(entityId)) {
      return;
    }

    if (payload.state === null || payload.state === undefined) {
      store.patch({}, [entityId]);
      return;
    }

    if (!isRecord(payload.state)) {
      return;
    }

    store.patch(
      mapHassEntities(
        { [entityId]: payload.state } as unknown as HassEntities,
        hassUrlRef.current,
        store.getRawSnapshot(),
      ),
    );
  }, [store]);

  // A batch of changes becomes one store update, so its subscribers render
  // once per burst of Home Assistant events instead of once per entity.
  const applyStatesChanged = useCallback((payload: HaPanelStatesChangedPayload) => {
    if (!Array.isArray(payload.changes)) {
      return;
    }
    const updated: Record<string, unknown> = {};
    const removed: string[] = [];
    for (const change of payload.changes.slice(0, MAX_BRIDGE_STATES)) {
      if (!isRecord(change)) continue;
      const entityId = typeof change.entityId === 'string' ? change.entityId.trim() : '';
      if (!HA_ENTITY_ID_PATTERN.test(entityId)) continue;
      if (change.state === null || change.state === undefined) {
        removed.push(entityId);
      } else if (isRecord(change.state)) {
        updated[entityId] = change.state;
      }
    }
    if (removed.length === 0 && Object.keys(updated).length === 0) {
      return;
    }
    const mapped = Object.keys(updated).length > 0
      ? mapHassEntities(updated as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot())
      : {};
    store.patch(mapped, removed);
  }, [store]);

  // Asks the parent to forward registry changes (protocol 7). The parent
  // subscribes once per Home Assistant connection, so asking again after a
  // resync is harmless and covers a reloaded panel.
  const requestRegistryEvents = useCallback(() => {
    if (registryListenersRef.current.size === 0) return;
    if (!capabilitiesRef.current.includes('registry_events')) return;
    postToParent({ type: 'ha-panel-subscribe-registry-events' });
  }, [postToParent]);

  const subscribeRegistryEvents = useCallback(
    (listener: (kind: HaRegistryKind) => void) => {
      registryListenersRef.current.add(listener);
      if (statusRef.current === 'connected') requestRegistryEvents();
      return () => {
        registryListenersRef.current.delete(listener);
      };
    },
    [requestRegistryEvents],
  );

  // Home Assistant's own connection, as the parent reports it (protocol 6).
  // While it is down the dashboard says so and refuses commands, instead of
  // sending calls the frontend would queue and run minutes later.
  const applyHaConnection = useCallback(
    (connected: unknown, reportedBy: string) => {
      if (connected === false) {
        if (statusRef.current !== 'reconnecting') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'home-assistant-reported-disconnected',
            reportedBy,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('reconnecting');
        setError(tRef.current('platform.bridge.haReconnecting'));
        return false;
      }
      return true;
    },
    [],
  );

  useEffect(() => {
    if (!isInIframe || typeof window === 'undefined') {
      return;
    }

    if (!isManagedByParent) {
      setStatus('connecting');
      postToParent({ type: 'ha-panel-ready' });
      postToParent({ type: 'ha-panel-request-sync' });
    }

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent) {
        return;
      }
      if (event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data)) {
        return;
      }

      const payload = event.data as HaPanelPayloadBase;
      lastBridgeMessageAtRef.current = Date.now();

      if (payload.type === 'ha-panel-context') {
        const contextPayload = payload as HaPanelContextPayload;
        const urlCandidate =
          typeof contextPayload.hassUrl === 'string'
            ? normalizeHassUrl(contextPayload.hassUrl)
            : '';
        if (urlCandidate) {
          hassUrlRef.current = urlCandidate;
        }
        setBridgeProtocolVersion(
          Number.isSafeInteger(contextPayload.bridgeProtocolVersion) && Number(contextPayload.bridgeProtocolVersion) > 0
            ? Number(contextPayload.bridgeProtocolVersion)
            : null,
        );
        capabilitiesRef.current = parsePanelBridgeCapabilities(contextPayload.capabilities);
        setBridgeCapabilities(capabilitiesRef.current);
        setLocale(parsePanelLocale(contextPayload.locale));
        setIsManagedByParent(true);
        if (isPaused) {
          return;
        }
        if (!applyHaConnection(contextPayload.connected, 'context')) {
          return;
        }
        // A context message comes with every Home Assistant update; it never
        // demotes a working connection, only starts one.
        setStatus((current) => (current === 'connected' ? current : 'connecting'));
        if (statusRef.current !== 'connected') {
          postToParent({ type: 'ha-panel-request-sync' });
        }
        setError(null);
        return;
      }

      if (payload.type === 'ha-panel-pong') {
        if (isPaused) {
          return;
        }
        if (applyHaConnection((payload as { connected?: unknown }).connected, 'pong') && statusRef.current !== 'connected') {
          // Back from a Home Assistant outage: resynchronize everything.
          postToParent({ type: 'ha-panel-request-sync' });
        }
        return;
      }

      if (payload.type === 'ha-panel-areas') {
        if (!isPaused) {
          setHaAreas(parseAreaRegistryPayload((payload as { areas?: unknown }).areas));
        }
        return;
      }

      if (payload.type === 'ha-panel-registry-updated') {
        if (isPaused) {
          return;
        }
        const kinds = parsePanelRegistryEventKinds((payload as HaPanelRegistryUpdatedPayload).eventTypes);
        kinds.forEach((kind) => registryListenersRef.current.forEach((listener) => listener(kind)));
        return;
      }

      if (payload.type === 'ha-panel-states-changed') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        applyStatesChanged(payload as HaPanelStatesChangedPayload);
        return;
      }

      if (payload.type === 'ha-panel-snapshot') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        const snapshotPayload = payload as HaPanelSnapshotPayload;
        setBridgeProtocolVersion(
          Number.isSafeInteger(snapshotPayload.bridgeProtocolVersion) && Number(snapshotPayload.bridgeProtocolVersion) > 0
            ? Number(snapshotPayload.bridgeProtocolVersion)
            : null,
        );
        capabilitiesRef.current = parsePanelBridgeCapabilities(snapshotPayload.capabilities);
        setBridgeCapabilities(capabilitiesRef.current);
        setLocale(parsePanelLocale(snapshotPayload.locale));
        applySnapshot(snapshotPayload);
        if (applyHaConnection(snapshotPayload.connected, 'snapshot')) {
          if (statusRef.current === 'reconnecting' || statusRef.current === 'offline') {
            console.info('[CasaUI:connection]', {
              source: 'panel-bridge',
              event: 'connected',
              reason: 'snapshot-restored',
              previousStatus: statusRef.current,
              at: new Date().toISOString(),
            });
          }
          setStatus('connected');
          setError(null);
          requestRegistryEvents();
        }
        return;
      }

      if (payload.type === 'ha-panel-state-changed') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        applyStateChanged(payload as HaPanelStateChangedPayload);
        setStatus('connected');
        setError(null);
        return;
      }

      if (payload.type === 'ha-panel-call-service-result') {
        const resultPayload = payload as HaPanelCallServiceResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        const ok = resultPayload.ok === true;
        if (ok) {
          resolvePendingRequest(requestId, true);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
        return;
      }

      if (payload.type === 'ha-panel-call-api-result') {
        const resultPayload = payload as HaPanelCallApiResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        const ok = resultPayload.ok === true;
        if (ok) {
          resolvePendingRequest(requestId, resultPayload.result);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
        return;
      }

      if (payload.type === 'ha-panel-call-rest-result') {
        const resultPayload = payload as HaPanelCallRestResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        if (resultPayload.ok === true) {
          resolvePendingRequest(requestId, resultPayload.result ?? null);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [
    applyHaConnection,
    applySnapshot,
    applyStateChanged,
    applyStatesChanged,
    isInIframe,
    isManagedByParent,
    isPaused,
    postToParent,
    rejectPendingRequest,
    requestRegistryEvents,
    resolvePendingRequest,
    t,
  ]);

  useEffect(() => {
    if (!isInIframe || !isManagedByParent || isPaused || typeof window === 'undefined') {
      return;
    }
    const ping = () => {
      // Parents from protocol 6 answer a ping with a small pong; older ones
      // only know the full resynchronization.
      postToParent({
        type: capabilitiesRef.current.includes('heartbeat_ping') ? 'ha-panel-ping' : 'ha-panel-request-sync',
      });
    };
    const checkBridge = () => {
      // A hidden page gets its timers throttled to once a minute, which would
      // read as a lost bridge; it is judged again when it is shown.
      if (document.visibilityState === 'hidden') {
        return;
      }
      const elapsed = Date.now() - lastBridgeMessageAtRef.current;
      const heartbeatStatus = resolvePanelBridgeHeartbeatStatus(elapsed);
      if (heartbeatStatus === 'offline') {
        if (statusRef.current !== 'offline') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'bridge-heartbeat-timeout',
            elapsedMs: elapsed,
            nextStatus: heartbeatStatus,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('offline');
        setError(tRef.current('platform.bridge.offline'));
      } else if (heartbeatStatus === 'reconnecting') {
        if (statusRef.current !== 'reconnecting') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'bridge-heartbeat-timeout',
            elapsedMs: elapsed,
            nextStatus: heartbeatStatus,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('reconnecting');
        setError(tRef.current('platform.bridge.reconnecting'));
      }
      ping();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Whatever happened while hidden, start from a fresh full picture.
      lastBridgeMessageAtRef.current = Date.now();
      postToParent({ type: 'ha-panel-request-sync' });
    };
    const intervalId = window.setInterval(checkBridge, BRIDGE_HEARTBEAT_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isInIframe, isManagedByParent, isPaused, postToParent]);

  useEffect(() => {
    // The ref holds the same Map for the life of the hook (never reassigned).
    const pendingRequests = pendingRequestsRef.current;
    return () => {
      pendingRequests.forEach((pending, requestId) => {
        pendingRequests.delete(requestId);
        globalThis.clearTimeout(pending.timeoutId);
        pending.reject(new Error(tRef.current('platform.bridge.closed')));
      });
    };
  }, []);

  const connect = useCallback(async () => {
    if (!isInIframe || !isManagedByParent) {
      setStatus('error');
      setError(tRef.current('platform.bridge.notInPage'));
      // Inside a frame the page around it may only not have answered yet. It
      // is asked again, as on the first load; its answer replaces this error.
      if (isInIframe) {
        postToParent({ type: 'ha-panel-ready' });
        postToParent({ type: 'ha-panel-request-sync' });
      }
      return;
    }
    setIsPaused(false);
    setStatus('connecting');
    setError(null);
    lastBridgeMessageAtRef.current = Date.now();
    postToParent({ type: 'ha-panel-request-sync' });
  }, [isInIframe, isManagedByParent, postToParent]);

  const disconnect = useCallback(() => {
    setIsPaused(true);
    setStatus('disconnected_by_user');
    setError(null);
    store.clear();
    setHaAreas([]);
    setBridgeProtocolVersion(null);
    setBridgeCapabilities([]);
    setLocale(null);
  }, [store]);

  const callService = useCallback(
    async (domain: string, service: string, serviceData: Record<string, unknown>) => {
      if (!validatePanelServiceRequest(domain, service, serviceData)) {
        setError(tRef.current('platform.bridge.serviceRequestInvalid'));
        return false;
      }
      try {
        await sendRequest<boolean>('ha-panel-call-service', {
          domain,
          service,
          serviceData,
        });
        setError(null);
        return true;
      } catch (requestError) {
        if (requestError instanceof BridgeRequestTimeoutError) {
          // Sent, not yet answered: the device state will confirm or not.
          return true;
        }
        setError(requestError instanceof Error ? requestError.message : tRef.current('platform.connection.requestFailed'));
        return false;
      }
    },
    [sendRequest],
  );

  const callApi = useCallback(
    async <TResponse = unknown,>(
      message: Record<string, unknown>,
      options?: { reportError?: boolean; throwOnError?: boolean },
    ) => {
      if (!validatePanelApiMessage(message)) {
        const validationError = new Error(tRef.current('platform.bridge.apiTypeNotAllowed'));
        if (options?.reportError !== false) {
          setError(validationError.message);
        }
        if (options?.throwOnError) {
          throw validationError;
        }
        return null;
      }
      try {
        const response = await sendRequest<TResponse>('ha-panel-call-api', { message });
        if (options?.reportError !== false) {
          setError(null);
        }
        return response;
      } catch (requestError) {
        if (options?.reportError !== false) {
          setError(requestError instanceof Error ? requestError.message : tRef.current('platform.connection.requestFailed'));
        }
        if (options?.throwOnError) {
          throw requestError;
        }
        return null;
      }
    },
    [sendRequest],
  );

  const callRest = useCallback(
    async <TResponse = unknown,>(method: HaRestMethod, path: string, data?: Record<string, unknown>) => {
      // The parent advertises this channel only from bridge protocol 3 onward.
      // Without it the request would simply never be answered, so it is refused
      // here with a reason the workspace can show.
      if (!bridgeCapabilities.includes('automation_config')) {
        throw new Error(tRef.current('platform.bridge.restChannelMissing'));
      }
      if (!validatePanelRestRequest(method, path, data)) {
        throw new Error(tRef.current('platform.bridge.restRequestNotAllowed'));
      }
      const payload: Record<string, unknown> = { method, path };
      if (method === 'POST') {
        payload.data = data;
      }
      return sendRequest<TResponse>('ha-panel-call-rest', payload);
    },
    [bridgeCapabilities, sendRequest],
  );

  // Client error reports travel over the bridge while it is up.
  useClientLogTransport({
    source: 'bridge',
    status,
    enabled: isInIframe && isManagedByParent && !isPaused,
    callApi,
  });

  // What this connection can do, in the words every connection uses.
  const capabilities = useMemo(() => panelTransportCapabilities(bridgeCapabilities), [bridgeCapabilities]);

  return {
    kind: 'panel' as const,
    capabilities,
    isManagedByParent,
    bridgeProtocolVersion,
    bridgeCapabilities,
    locale,
    supportsSharedConfiguration: bridgeCapabilities.includes('shared_configuration'),
    supportsAppConfigurations: bridgeCapabilities.includes('app_configurations'),
    supportsAutomationConfig: bridgeCapabilities.includes('automation_config'),
    supportsWebrtcSigning: bridgeCapabilities.includes('webrtc_signing'),
    supportsRadioStream: bridgeCapabilities.includes('radio_stream'),
    // Parents from protocol 7 forward Home Assistant's registry events.
    supportsRegistryEvents: bridgeCapabilities.includes('registry_events'),
    subscribeRegistryEvents,
    hassUrl: hassUrlRef.current,
    status,
    error,
    store,
    haAreas,
    connect,
    disconnect,
    callService,
    callApi,
    callRest,
  };
}

export default useHaPanelBridgeConnection;
