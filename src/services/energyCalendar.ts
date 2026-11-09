/**
 * The local calendar the energy insights count in: the start of an hour, a
 * day, a week, a month and a year, the window of each period the Consumption
 * page offers, and the bars of its chart.
 *
 * Time is the browser's local time. Home Assistant aligns daily and monthly
 * statistics to its own time zone; the two are the same on a home's own
 * devices, and every bucket here is keyed by the local start of its row.
 */

export const HOUR_MS = 3_600_000;

export type EnergyPeriodKind = 'today' | 'week' | 'month' | 'year';
export type EnergyBucketSize = 'hour' | 'day' | 'month';
export type TimeRange = { start: number; end: number };

export function startOfLocalHour(timestamp: number) {
  const date = new Date(timestamp);
  date.setMinutes(0, 0, 0);
  return date.getTime();
}

export function startOfLocalDay(timestamp: number) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function addLocalDays(timestamp: number, days: number) {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Weeks start on Monday, as they do in every language Casa UI speaks. */
export function startOfLocalWeek(timestamp: number) {
  const day = startOfLocalDay(timestamp);
  const mondayOffset = (new Date(day).getDay() + 6) % 7;
  return addLocalDays(day, -mondayOffset);
}

export function startOfLocalMonth(timestamp: number) {
  const date = new Date(timestamp);
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** For the first of a month only, so no month overflows into the next. */
export function addLocalMonths(monthStart: number, months: number) {
  const date = new Date(monthStart);
  date.setMonth(date.getMonth() + months, 1);
  return date.getTime();
}

export function startOfLocalYear(timestamp: number) {
  const date = new Date(timestamp);
  date.setMonth(0, 1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export type EnergyPeriodWindow = {
  kind: EnergyPeriodKind;
  current: TimeRange;
  previous: TimeRange;
  /** The same month a year earlier, for the month view only. */
  lastYear: TimeRange | null;
  /** The chart's bars. */
  bucket: EnergyBucketSize;
  /** What is asked of Home Assistant: hours (exact tariff split) or months. */
  fetch: 'hour' | 'month';
};

export function resolveEnergyPeriodWindow(kind: EnergyPeriodKind, now: number): EnergyPeriodWindow {
  if (kind === 'today') {
    const start = startOfLocalDay(now);
    return {
      kind,
      current: { start, end: addLocalDays(start, 1) },
      previous: { start: addLocalDays(start, -1), end: start },
      lastYear: null,
      bucket: 'hour',
      fetch: 'hour',
    };
  }
  if (kind === 'week') {
    const start = startOfLocalWeek(now);
    return {
      kind,
      current: { start, end: addLocalDays(start, 7) },
      previous: { start: addLocalDays(start, -7), end: start },
      lastYear: null,
      bucket: 'day',
      fetch: 'hour',
    };
  }
  if (kind === 'month') {
    const start = startOfLocalMonth(now);
    return {
      kind,
      current: { start, end: addLocalMonths(start, 1) },
      previous: { start: addLocalMonths(start, -1), end: start },
      lastYear: { start: addLocalMonths(start, -12), end: addLocalMonths(start, -11) },
      bucket: 'day',
      fetch: 'hour',
    };
  }
  const start = startOfLocalYear(now);
  return {
    kind,
    current: { start, end: addLocalMonths(start, 12) },
    previous: { start: addLocalMonths(start, -12), end: start },
    lastYear: null,
    bucket: 'month',
    fetch: 'month',
  };
}

export function bucketStartFor(timestamp: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') return startOfLocalHour(timestamp);
  if (bucket === 'day') return startOfLocalDay(timestamp);
  return startOfLocalMonth(timestamp);
}

function nextBucketStart(start: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') return start + HOUR_MS;
  if (bucket === 'day') return addLocalDays(start, 1);
  return addLocalMonths(start, 1);
}

/** Every bar of a range, including those still in the future. */
export function listBuckets(range: TimeRange, bucket: EnergyBucketSize): TimeRange[] {
  const buckets: TimeRange[] = [];
  let start = range.start;
  // 800 bounds the loop whatever the input: a month of hours is 745.
  while (start < range.end && buckets.length < 800) {
    const end = Math.min(nextBucketStart(start, bucket), range.end);
    buckets.push({ start, end });
    start = end;
  }
  return buckets;
}
