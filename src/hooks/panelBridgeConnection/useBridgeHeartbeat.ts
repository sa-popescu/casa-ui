// Keeps watch over the bridge while the page is shown: pings the parent page at
// an interval, reports a bridge gone quiet as reconnecting and then offline,
// and asks for a full picture when the page becomes visible again.
import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { HaConnectionStatus } from '../useHaLiveConnection';
import { BRIDGE_HEARTBEAT_INTERVAL_MS } from '../../services/panelBridgePayloads';
import { resolvePanelBridgeHeartbeatStatus } from '../../services/panelBridgeAllowList';
import type { BridgeStatusRef, BridgeTranslateRef, PostToParent } from './bridgeConnectionTypes';

export function useBridgeHeartbeat({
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
}: {
  isInIframe: boolean;
  isManagedByParent: boolean;
  isPaused: boolean;
  postToParent: PostToParent;
  tRef: BridgeTranslateRef;
  statusRef: BridgeStatusRef;
  capabilitiesRef: RefObject<string[]>;
  lastBridgeMessageAtRef: RefObject<number>;
  setStatus: Dispatch<SetStateAction<HaConnectionStatus>>;
  setError: Dispatch<SetStateAction<string | null>>;
}) {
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
  }, [
    isInIframe, isManagedByParent, isPaused, postToParent,
    // From the connection hook: they never change, and are listed for the lint rule only.
    tRef, statusRef, capabilitiesRef, lastBridgeMessageAtRef, setStatus, setError,
  ]);
}
