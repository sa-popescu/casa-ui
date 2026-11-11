// The requests the panel sends to the page around it and waits for: each one
// is checked against the allow-list, given an id and a timeout, and kept until
// its answer resolves or rejects it.
import { useCallback, type RefObject } from 'react';
import {
  type PendingRequestRecord,
  REQUEST_TIMEOUT_MS,
  BridgeRequestTimeoutError,
  createRequestId,
} from '../../services/panelBridgePayloads';
import {
  validatePanelRestRequest,
  validatePanelServiceRequest,
  validatePanelApiMessage,
} from '../../services/panelBridgeAllowList';
import type { BridgeStatusRef, BridgeTranslateRef, PostToParent } from './bridgeConnectionTypes';

export function useBridgeRequests({
  pendingRequestsRef,
  statusRef,
  tRef,
  isInIframe,
  isManagedByParent,
  isPaused,
  postToParent,
}: {
  pendingRequestsRef: RefObject<Map<string, PendingRequestRecord>>;
  statusRef: BridgeStatusRef;
  tRef: BridgeTranslateRef;
  isInIframe: boolean;
  isManagedByParent: boolean;
  isPaused: boolean;
  postToParent: PostToParent;
}) {
  const rejectPendingRequest = useCallback((requestId: string, reason: Error) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.reject(reason);
  }, [
    // From the connection hook: it never changes, and is listed for the lint rule only.
    pendingRequestsRef,
  ]);

  const resolvePendingRequest = useCallback((requestId: string, payload: unknown) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.resolve(payload);
  }, [
    // From the connection hook: it never changes, and is listed for the lint rule only.
    pendingRequestsRef,
  ]);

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
    [
      isInIframe, isManagedByParent, isPaused, postToParent, rejectPendingRequest,
      // From the connection hook: they never change, and are listed for the lint rule only.
      pendingRequestsRef, statusRef, tRef,
    ],
  );

  return { rejectPendingRequest, resolvePendingRequest, sendRequest };
}
