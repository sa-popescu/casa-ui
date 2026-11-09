// The time, refreshed once a minute, for the labels that count from a moment.

import { useEffect, useState } from 'react';

// Re-render once a minute so uptime/duration labels stay fresh.
export function useMinuteTick() {
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return nowTick;
}
