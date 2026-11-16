// The three calls the dashboard makes through the bridge: a service call, a
// websocket API message and a REST request, each checked before it is sent
// and with its failure turned into the connection's error message.
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { type HaRestMethod, BridgeRequestTimeoutError } from '../../services/panelBridgePayloads';
import {
  validatePanelRestRequest,
  validatePanelServiceRequest,
  validatePanelApiMessage,
} from '../../services/panelBridgeAllowList';
import type { BridgeTranslateRef } from './bridgeConnectionTypes';
import type { useBridgeRequests } from './useBridgeRequests';

export function useBridgeCalls({
  sendRequest,
  bridgeCapabilities,
  tRef,
  setError,
}: {
  sendRequest: ReturnType<typeof useBridgeRequests>['sendRequest'];
  bridgeCapabilities: string[];
  tRef: BridgeTranslateRef;
  setError: Dispatch<SetStateAction<string | null>>;
}) {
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
    [
      sendRequest,
      // From the connection hook: they never change, and are listed for the lint rule only.
      tRef, setError,
    ],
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
    [
      sendRequest,
      // From the connection hook: they never change, and are listed for the lint rule only.
      tRef, setError,
    ],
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
    [
      // The capabilities are read from state, not from capabilitiesRef, on
      // purpose: when the parent reports them after the automation editor
      // opened, callRest changes and the editor loads the automation again
      // instead of staying on "channel missing".
      bridgeCapabilities, sendRequest,
      // From the connection hook: it never changes, and is listed for the lint rule only.
      tRef,
    ],
  );

  return { callService, callApi, callRest };
}
