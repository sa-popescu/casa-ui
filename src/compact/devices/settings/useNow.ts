// The current time, refreshed every half minute, for the spans a device's
// page shows ("offline for", "connected for").
import { useEffect, useState } from 'react';

// How long since a device was last heard of, for the offline note.
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
