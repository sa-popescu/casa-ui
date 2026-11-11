// The sleep timer's clock: setting a time, and the tick that fades the radio
// out and stops it when the time is up.
import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { sleepFadeLevel } from '../radioModel';
import { SLEEP_TICK_MS } from './radioPlayerTimings';
import type { RadioSleepTimer } from './radioPlayerTypes';

type RadioSleepCountdownSources = {
  sleepTimer: RadioSleepTimer | null;
  stop: () => void;
  endSleep: (after?: Promise<unknown>) => void;
  fadeToRef: RefObject<(level: number) => void>;
  setSleepTimerState: Dispatch<SetStateAction<RadioSleepTimer | null>>;
};

export function useRadioSleepCountdown({
  sleepTimer,
  stop,
  endSleep,
  fadeToRef,
  setSleepTimerState,
}: RadioSleepCountdownSources) {
  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      // A new time, or none: whatever a running fade lowered comes back first.
      endSleep();
      if (minutes !== null && minutes > 0) setSleepTimerState({ minutes, endsAt: Date.now() + minutes * 60_000 });
    },
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [endSleep],
  );

  const stopRef = useRef(stop);
  stopRef.current = stop;
  const sleepEndsAt = sleepTimer?.endsAt ?? null;
  useEffect(() => {
    if (sleepEndsAt === null) return undefined;
    const tick = () => {
      const remaining = sleepEndsAt - Date.now();
      if (remaining <= 0) {
        stopRef.current();
        return;
      }
      const level = sleepFadeLevel(remaining);
      if (level < 1) fadeToRef.current(level);
    };
    tick();
    const timer = window.setInterval(tick, SLEEP_TICK_MS);
    return () => window.clearInterval(timer);
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sleepEndsAt]);

  return { setSleepTimer, stopRef };
}
