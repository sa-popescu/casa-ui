/**
 * Loads the security page's recent events from Home Assistant's logbook.
 *
 * One request when the page opens, and another shortly after one of the
 * watched entities changes state, so a door opened while the page is on screen
 * shows up without a reload. Refreshes are spaced by at least
 * SECURITY_EVENTS_REFRESH_GAP_MS: every request is a recorder query on the
 * Raspberry Pi, and a motion sensor can flip every few seconds.
 */

import { useEffect, useRef, useState } from 'react';
import {
  fetchActivityEvents,
  type ActivityEvent,
  type ActivityFetchStatus,
  type HaApiCaller,
} from '../services/haLogbook';

export const SECURITY_EVENTS_WINDOW_HOURS = 24;
export const SECURITY_EVENTS_REFRESH_GAP_MS = 20_000;
/** Lets a burst of changes (a door and the motion behind it) settle into one request. */
export const SECURITY_EVENTS_SETTLE_MS = 1_500;

export type SecurityEventsStatus = 'idle' | 'loading' | ActivityFetchStatus;

export type UseSecurityEventsInput = {
  /** False while Home Assistant is not connected or the section is hidden. */
  enabled: boolean;
  onCallApi?: HaApiCaller;
  entityIds: readonly string[];
  /** Changes whenever a watched entity changes state; it schedules a refresh. */
  stateSignature: string;
};

export function useSecurityEvents({
  enabled,
  onCallApi,
  entityIds,
  stateSignature,
}: UseSecurityEventsInput): { status: SecurityEventsStatus; events: ActivityEvent[] } {
  const [status, setStatus] = useState<SecurityEventsStatus>('idle');
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const lastFetchAtRef = useRef(0);
  const lastEntityKeyRef = useRef('');
  const entityKey = entityIds.join(',');
  // An answer is applied only while it still matches the entities on screen.
  // A state change reschedules the next refresh but never drops an answer
  // already on its way.
  const currentRequestKeyRef = useRef('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentRequestKeyRef.current = enabled && onCallApi ? entityKey : '';
    if (!enabled || !onCallApi) {
      setStatus('idle');
      return undefined;
    }
    if (entityKey.length === 0) {
      lastEntityKeyRef.current = '';
      setEvents([]);
      setStatus('empty');
      return undefined;
    }

    // A new set of entities is a new question and is asked at once; a state
    // change only refreshes the answer, and waits for its turn.
    const isNewQuestion = lastEntityKeyRef.current !== entityKey;
    const delay = isNewQuestion
      ? 0
      : Math.max(SECURITY_EVENTS_SETTLE_MS, lastFetchAtRef.current + SECURITY_EVENTS_REFRESH_GAP_MS - Date.now());

    const timer = window.setTimeout(() => {
      lastFetchAtRef.current = Date.now();
      lastEntityKeyRef.current = entityKey;
      if (isNewQuestion) setStatus('loading');
      void fetchActivityEvents(onCallApi, {
        windowHours: SECURITY_EVENTS_WINDOW_HOURS,
        entityIds: entityKey.split(','),
      }).then((result) => {
        if (!mountedRef.current || currentRequestKeyRef.current !== entityKey) return;
        // A failed refresh keeps what is already on screen.
        if (result.status === 'unavailable' && !isNewQuestion) return;
        setEvents(result.events);
        setStatus(result.status);
      });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [enabled, onCallApi, entityKey, stateSignature]);

  return { status, events };
}
