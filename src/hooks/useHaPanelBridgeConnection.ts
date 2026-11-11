// The connection to Home Assistant through the page around the frame (the
// panel bridge). Its parts stand under ./panelBridgeConnection/: the requests,
// the entity updates, the message listener, the heartbeat and the calls.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createHaEntityStore } from '../services/haEntityStore';
import { type HaRegistryKind } from '../services/haRegistryService';
import { useI18n } from '../i18n/I18nProvider';
import { panelTransportCapabilities } from '../services/haTransport';
import type { HaArea } from '../services/haAreas';
import type { HaConnectionStatus } from './useHaLiveConnection';
import { useClientLogTransport } from './useClientLogTransport';

import { PendingRequestRecord } from '../services/panelBridgePayloads';
import { useBridgeRequests } from './panelBridgeConnection/useBridgeRequests';
import { useBridgeEntityUpdates } from './panelBridgeConnection/useBridgeEntityUpdates';
import { useBridgeMessages } from './panelBridgeConnection/useBridgeMessages';
import { useBridgeHeartbeat } from './panelBridgeConnection/useBridgeHeartbeat';
import { useBridgeCalls } from './panelBridgeConnection/useBridgeCalls';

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

  const { rejectPendingRequest, resolvePendingRequest, sendRequest } = useBridgeRequests({
    pendingRequestsRef,
    statusRef,
    tRef,
    isInIframe,
    isManagedByParent,
    isPaused,
    postToParent,
  });

  const { applySnapshot, applyStateChanged, applyStatesChanged } = useBridgeEntityUpdates({
    store,
    hassUrlRef,
    setHaAreas,
  });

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

  useBridgeMessages({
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
    tRef,
    statusRef,
    hassUrlRef,
    capabilitiesRef,
    lastBridgeMessageAtRef,
    pendingRequestsRef,
    registryListenersRef,
    setStatus,
    setError,
    setHaAreas,
    setIsManagedByParent,
    setBridgeProtocolVersion,
    setBridgeCapabilities,
    setLocale,
  });

  useBridgeHeartbeat({
    isInIframe,
    isManagedByParent,
    isPaused,
    postToParent,
    tRef,
    statusRef,
    capabilitiesRef,
    lastBridgeMessageAtRef,
    setStatus,
    setError,
  });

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

  const { callService, callApi, callRest } = useBridgeCalls({
    sendRequest,
    bridgeCapabilities,
    tRef,
    setError,
  });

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
