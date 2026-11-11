// A connection that went quiet: the ping that notices it, the status while
// the library reconnects, and the delay after which the app says offline.
import { useCallback, type RefObject } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import {
  HA_CONNECTION_OFFLINE_DELAY_MS,
  HA_CONNECTION_WATCHDOG_INTERVAL_MS,
  HA_CONNECTION_WATCHDOG_TIMEOUT_MS,
  type HaConnectionStatus,
} from '../../services/haConnectionState';
import type { LiveConnectionRef, LiveStatusRef, LiveTranslate, SetLiveError } from './liveConnectionTypes';

export function useConnectionWatchdog({
  connectionRef,
  statusRef,
  manualDisconnectRef,
  offlineTimeoutRef,
  watchdogIntervalRef,
  watchdogInFlightRef,
  updateStatus,
  setError,
  t,
}: {
  connectionRef: LiveConnectionRef;
  statusRef: LiveStatusRef;
  manualDisconnectRef: RefObject<boolean>;
  offlineTimeoutRef: RefObject<number | null>;
  watchdogIntervalRef: RefObject<number | null>;
  watchdogInFlightRef: RefObject<boolean>;
  updateStatus: (nextStatus: HaConnectionStatus) => void;
  setError: SetLiveError;
  t: LiveTranslate;
}) {
  const clearOfflineTimeout = useCallback(() => {
    if (offlineTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(offlineTimeoutRef.current);
    }
    offlineTimeoutRef.current = null;
  }, [
    // From the connection hook: they never change, and are listed for the lint rule only.
    offlineTimeoutRef,
  ]);

  const clearWatchdog = useCallback(() => {
    if (watchdogIntervalRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(watchdogIntervalRef.current);
    }
    watchdogIntervalRef.current = null;
    watchdogInFlightRef.current = false;
  }, [
    // From the connection hook: they never change, and are listed for the lint rule only.
    watchdogIntervalRef, watchdogInFlightRef,
  ]);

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
  }, [
    clearOfflineTimeout, t, updateStatus,
    // From the connection hook: they never change, and are listed for the lint rule only.
    offlineTimeoutRef, statusRef, setError,
  ]);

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
  }, [
    clearWatchdog, scheduleOfflineState, t, updateStatus,
    // From the connection hook: they never change, and are listed for the lint rule only.
    manualDisconnectRef, statusRef, setError,
  ]);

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
  }, [
    clearWatchdog, markTransientDisconnection,
    // From the connection hook: they never change, and are listed for the lint rule only.
    watchdogIntervalRef, watchdogInFlightRef, connectionRef, statusRef,
  ]);

  return { clearOfflineTimeout, clearWatchdog, markTransientDisconnection, startWatchdog };
}
