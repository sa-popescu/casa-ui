// Service calls and websocket requests over the direct connection. No
// token passes through here: the socket is already signed in.
import { useCallback } from 'react';
import { callService as callHaService } from 'home-assistant-js-websocket';
import { validatePanelApiMessage, validatePanelServiceRequest } from '../../services/panelBridgeAllowList';
import { RequestTimeoutError, toHaCommandError, withRequestTimeout } from './commandErrors';
import type { LiveConnectionRef, LiveStatusRef, LiveTranslate, SetLiveError } from './liveConnectionTypes';

export function useLiveCommands({
  connectionRef,
  statusRef,
  setError,
  t,
}: {
  connectionRef: LiveConnectionRef;
  statusRef: LiveStatusRef;
  setError: SetLiveError;
  t: LiveTranslate;
}) {
  // callService and callApi pass the gate the panel bridge applies before a
  // request leaves the app, so this connection sends nothing the panel would
  // refuse. The hook's own messages (the entity subscription, registry events,
  // the area list, the watchdog's ping) are written in the hook and do not pass it.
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
    [
      t,
      // From the connection hook: they never change, and are listed for the lint rule only.
      statusRef, connectionRef, setError,
    ],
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
    [
      t,
      // From the connection hook: they never change, and are listed for the lint rule only.
      statusRef, connectionRef, setError,
    ],
  );

  return { callService, callApi };
}
