import { useEffect, useState } from 'react';
import { msUntilNextMinute } from './idleModel';

/**
 * The current time, updated on each new minute while `active`: enough for a
 * clock without seconds, for "5 minutes ago" and for the night window.
 */
export function useMinuteClock(active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      timer = setTimeout(tick, msUntilNextMinute(current));
    };
    // Caught up at once: the value may be from long ago when this turns active.
    tick();
    return () => clearTimeout(timer);
  }, [active]);
  return now;
}
