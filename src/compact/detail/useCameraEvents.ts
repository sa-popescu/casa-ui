import { useEffect, useRef, useState } from 'react';
import type { HaApiCaller } from '../../services/haHistory';
import { buildCameraEventsRequest, parseCameraEvents, type CameraEvent, type CameraEventSource } from './cameraEvents';

// A new detection refreshes the list, but never more often than this: every
// request is a recorder query on the Raspberry Pi, and a motion sensor can
// flip every few seconds.
export const CAMERA_EVENTS_REFRESH_GAP_MS = 20_000;
// Lets a burst of changes (motion, then person) settle into one request.
const SETTLE_MS = 1_500;

export type CameraEventsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'unavailable';

// The camera's recent events, loaded while its sheet is open: once on open,
// then after its sensors change. Nothing is fetched while `enabled` is false
// (camera off or unreachable, Home Assistant not connected).
export function useCameraEvents({
  enabled,
  callApi,
  sources,
  signature,
}: {
  enabled: boolean;
  callApi?: HaApiCaller;
  sources: CameraEventSource[];
  signature: string;
}): { status: CameraEventsStatus; events: CameraEvent[] } {
  const [status, setStatus] = useState<CameraEventsStatus>('idle');
  const [events, setEvents] = useState<CameraEvent[]>([]);
  const lastFetchAtRef = useRef(0);
  const lastKeyRef = useRef('');
  const currentKeyRef = useRef('');
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const key = sources.map((source) => source.entityId).join(',');
  const active = enabled && Boolean(callApi) && key.length > 0;

  useEffect(() => {
    currentKeyRef.current = active ? key : '';
    if (!active || !callApi) {
      lastKeyRef.current = '';
      setStatus('idle');
      return undefined;
    }
    // New sources are a new question, asked at once; a state change only
    // refreshes the answer, and waits for its turn.
    const isNewQuestion = lastKeyRef.current !== key;
    const delay = isNewQuestion ? 0 : Math.max(SETTLE_MS, lastFetchAtRef.current + CAMERA_EVENTS_REFRESH_GAP_MS - Date.now());
    const timer = window.setTimeout(() => {
      const nowMs = Date.now();
      const asked = sourcesRef.current;
      lastFetchAtRef.current = nowMs;
      lastKeyRef.current = key;
      if (isNewQuestion) setStatus('loading');
      void Promise.resolve()
        .then(() => callApi(buildCameraEventsRequest(asked, nowMs), { reportError: false }))
        .catch(() => null)
        .then((payload) => {
          if (currentKeyRef.current !== key) return;
          if (payload === null || payload === undefined) {
            // A failed refresh keeps what is already on screen.
            if (isNewQuestion) {
              setEvents([]);
              setStatus('unavailable');
            }
            return;
          }
          const parsed = parseCameraEvents(payload, asked, { nowMs });
          setEvents(parsed);
          setStatus(parsed.length > 0 ? 'ready' : 'empty');
        });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [active, callApi, key, signature]);

  useEffect(() => () => {
    currentKeyRef.current = '';
  }, []);

  return { status, events };
}
