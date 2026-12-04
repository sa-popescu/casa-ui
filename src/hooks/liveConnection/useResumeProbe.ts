// Back in the foreground (the installed app on a phone is suspended while
// another app is open), back from the page cache, or back online: the socket
// may have died in the meantime without saying so. It is asked at once, with
// a short deadline, and replaced if it does not answer, so the app and the
// live camera do not wait for the next watchdog round.
import { useEffect, type RefObject } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import { HA_CONNECTION_RESUME_PROBE_TIMEOUT_MS } from '../../services/haConnectionState';
import type { LiveConnectionRef, LiveStatusRef } from './liveConnectionTypes';

export function useResumeProbe({
  connectionRef,
  statusRef,
  manualDisconnectRef,
  probeConnection,
}: {
  connectionRef: LiveConnectionRef;
  statusRef: LiveStatusRef;
  manualDisconnectRef: RefObject<boolean>;
  probeConnection: (connection: Connection, timeoutMs?: number) => void;
}) {
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return undefined;
    const recheck = () => {
      if (document.hidden || manualDisconnectRef.current) return;
      const connection = connectionRef.current;
      if (connection && statusRef.current === 'connected') {
        probeConnection(connection, HA_CONNECTION_RESUME_PROBE_TIMEOUT_MS);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheck();
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', recheck);
    };
  }, [
    probeConnection,
    // From the connection hook: they never change, and are listed for the lint rule only.
    connectionRef, statusRef, manualDisconnectRef,
  ]);
}
