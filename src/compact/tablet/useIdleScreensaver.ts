import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * When the wall tablet has been left alone long enough to show the
 * screensaver, and the ways back: a tap on the screensaver (it calls `wake`),
 * a key, or the chosen motion sensor turning on.
 *
 * Every touch, click, key or wheel on the page restarts the count. The events
 * are only timestamped; one timer runs and, when it fires early because
 * someone was busy in between, waits for the rest.
 */

// What counts as someone using the tablet. pointermove covers a mouse on the
// Windows tablet; on a touch screen it only fires during a touch anyway.
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export type IdleScreensaverOptions = {
  /** Wall tablet mode is on. */
  enabled: boolean;
  idleMs: number;
  /** Nothing starts while this is true (an edit session, the baby monitor), and a showing screensaver closes. */
  paused?: boolean;
  /** The wake sensor's state; its change to "on" wakes the screen and restarts the count. */
  motionState?: string | null;
  /** Asked when the time is up: true postpones the screensaver (a video is playing). */
  isBusy?: () => boolean;
};

export function useIdleScreensaver({ enabled, idleMs, paused = false, motionState, isBusy }: IdleScreensaverOptions) {
  const [isIdle, setIsIdle] = useState(false);
  // Asked for from outside (another device sent "sleep"): shown at once, also
  // where wall tablet mode is off, but never over what pauses the screensaver.
  const [forced, setForced] = useState(false);
  const lastActivityRef = useRef(0);
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const active = enabled && !paused && idleMs > 0;

  const wake = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIsIdle(false);
    setForced(false);
  }, []);

  const sleep = useCallback(() => setForced(true), []);
  useEffect(() => {
    if (paused) setForced(false);
  }, [paused]);
  const shown = !paused && ((active && isIdle) || forced);

  // Counting down while awake.
  useEffect(() => {
    if (!active) {
      setIsIdle(false);
      return;
    }
    if (isIdle) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const remaining = lastActivityRef.current + idleMs - Date.now();
      timer = setTimeout(check, Math.max(0, remaining));
    };
    const check = () => {
      const remaining = lastActivityRef.current + idleMs - Date.now();
      if (remaining > 0) {
        schedule();
        return;
      }
      if (isBusyRef.current?.()) {
        lastActivityRef.current = Date.now();
        schedule();
        return;
      }
      setIsIdle(true);
    };
    const handleActivity = () => {
      lastActivityRef.current = Date.now();
    };

    // The count starts when the mode turns on, the delay changes or the screen wakes.
    lastActivityRef.current = Date.now();
    schedule();
    ACTIVITY_EVENTS.forEach((type) => window.addEventListener(type, handleActivity, { capture: true, passive: true }));
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((type) => window.removeEventListener(type, handleActivity, { capture: true }));
    };
  }, [active, idleMs, isIdle]);

  // A key wakes the screen and goes no further, so that Enter or Space does
  // not also press whatever had focus under the screensaver.
  useEffect(() => {
    if (!shown) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      wake();
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [shown, wake]);

  // Someone walked up: the sensor turned on.
  const previousMotionRef = useRef(motionState);
  useEffect(() => {
    const previous = previousMotionRef.current;
    previousMotionRef.current = motionState;
    if (!active || motionState !== 'on' || previous === 'on') return;
    wake();
  }, [active, motionState, wake]);

  return { isIdle: shown, wake, sleep };
}
