import { useEffect, useRef } from 'react';
import {
  noteClientLogConnectionStatus,
  registerClientLogTransport,
} from '../services/clientLog';
import type { ClientLogSource } from '../services/clientLogCollector';
import { CLIENT_LOG_REPORT_TYPE } from '../services/clientLogProtocol';

type ApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

/**
 * Lends a connection to Home Assistant to the client error reports: while it
 * is connected, reports go through it as `casaui/client_log/report`, and every
 * status it passes through is noted, so a connection that keeps dropping is
 * reported once it is back. Called by the panel bridge and the direct
 * websocket; the collector prefers the bridge when both are up.
 *
 * A report never shows an error on screen (`reportError: false`), and its
 * failure only tells the collector to try later or to stop.
 */
export function useClientLogTransport({
  source,
  status,
  enabled,
  callApi,
}: {
  source: ClientLogSource;
  status: string;
  enabled: boolean;
  callApi: ApiCaller;
}) {
  const callApiRef = useRef(callApi);
  useEffect(() => {
    callApiRef.current = callApi;
  }, [callApi]);

  useEffect(() => {
    if (enabled) noteClientLogConnectionStatus(source, status);
  }, [enabled, source, status]);

  const connected = enabled && status === 'connected';
  useEffect(() => {
    if (!connected) return undefined;
    return registerClientLogTransport(source, (reports) =>
      callApiRef.current({ type: CLIENT_LOG_REPORT_TYPE, reports }, { reportError: false, throwOnError: true }),
    );
  }, [connected, source]);
}
