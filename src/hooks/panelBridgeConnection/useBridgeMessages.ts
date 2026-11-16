// Listens to the messages of the page around the frame and acts on each kind:
// context, pong, areas, registry updates, snapshots, state changes and the
// answers to the panel's own requests.
import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { normalizeHassUrl } from '../../services/haLive';
import type { HaRegistryKind } from '../../services/haRegistryService';
import { type HaArea, parseAreaRegistryPayload } from '../../services/haAreas';
import type { HaConnectionStatus } from '../useHaLiveConnection';
import { isRecord } from '../../utils/values';
import {
  type HaPanelPayloadBase,
  type HaPanelContextPayload,
  type HaPanelSnapshotPayload,
  type HaPanelStateChangedPayload,
  type HaPanelStatesChangedPayload,
  type HaPanelCallServiceResultPayload,
  type HaPanelCallApiResultPayload,
  type HaPanelCallRestResultPayload,
  type HaPanelRegistryUpdatedPayload,
  type PendingRequestRecord,
  parsePanelRegistryEventKinds,
  parsePanelBridgeCapabilities,
  parsePanelLocale,
} from '../../services/panelBridgePayloads';
import { isValidPanelRequestId } from '../../services/panelBridgeAllowList';
import type { BridgeStatusRef, BridgeTranslateRef, PostToParent } from './bridgeConnectionTypes';

export function useBridgeMessages({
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
}: {
  applyHaConnection: (connected: unknown, reportedBy: string) => boolean;
  applySnapshot: (payload: HaPanelSnapshotPayload) => void;
  applyStateChanged: (payload: HaPanelStateChangedPayload) => void;
  applyStatesChanged: (payload: HaPanelStatesChangedPayload) => void;
  isInIframe: boolean;
  isManagedByParent: boolean;
  isPaused: boolean;
  postToParent: PostToParent;
  rejectPendingRequest: (requestId: string, reason: Error) => void;
  requestRegistryEvents: () => void;
  resolvePendingRequest: (requestId: string, payload: unknown) => void;
  // Translations are read through the ref: a catalog that loads after the
  // first paint must not run this effect again, which would post ready and
  // request-sync to the parent a second time.
  tRef: BridgeTranslateRef;
  statusRef: BridgeStatusRef;
  hassUrlRef: RefObject<string>;
  capabilitiesRef: RefObject<string[]>;
  lastBridgeMessageAtRef: RefObject<number>;
  pendingRequestsRef: RefObject<Map<string, PendingRequestRecord>>;
  registryListenersRef: RefObject<Set<(kind: HaRegistryKind) => void>>;
  setStatus: Dispatch<SetStateAction<HaConnectionStatus>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setHaAreas: Dispatch<SetStateAction<HaArea[]>>;
  setIsManagedByParent: Dispatch<SetStateAction<boolean>>;
  setBridgeProtocolVersion: Dispatch<SetStateAction<number | null>>;
  setBridgeCapabilities: Dispatch<SetStateAction<string[]>>;
  setLocale: Dispatch<SetStateAction<string | null>>;
}) {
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
        // For an old parent a state is the only sign that Home Assistant is
        // back. One that reports the connection itself says so in a context
        // or a snapshot, and a late state must not say it sooner.
        if (!capabilitiesRef.current.includes('ha_connection')) {
          setStatus('connected');
          setError(null);
        }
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
    // From the connection hook: they never change, and are listed for the lint rule only.
    tRef, statusRef, hassUrlRef, capabilitiesRef, lastBridgeMessageAtRef, pendingRequestsRef, registryListenersRef,
    setStatus, setError, setHaAreas, setIsManagedByParent, setBridgeProtocolVersion, setBridgeCapabilities, setLocale,
  ]);
}
