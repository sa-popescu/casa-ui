import { useEffect, useState } from 'react';
import { formatRelativePast, isSameCalendarDay, parseLastChangedMs } from '../../utils/stateDuration';

// "5 minutes ago" stays true while a sheet is open: half a minute is the
// coarsest tick that still turns "now" into "1 minute ago" without a lag.
const CLOCK_TICK_MS = 30_000;

export function useDetailClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(handle);
  }, []);
  return now;
}

// An ISO string or an epoch from Home Assistant, or undefined when it is not a
// time ("unknown" on a scene that never ran).
export function readTimestampMs(value: unknown): number | undefined {
  return parseLastChangedMs(value);
}

// "5 minutes ago", "acum 3 ore": the phrase comes from the platform.
export function formatAgo(timestampMs: number, now: number, locale: string): string {
  return formatRelativePast(Math.max(0, now - timestampMs), locale);
}

type FormatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;

// A moment as a clock time when it is today, with the day otherwise.
export function formatMoment(timestampMs: number, now: number, formatDate: FormatDate): string {
  return isSameCalendarDay(timestampMs, now)
    ? formatDate(timestampMs, { hour: '2-digit', minute: '2-digit' })
    : formatDate(timestampMs, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
