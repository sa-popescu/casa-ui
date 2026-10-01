/**
 * Turns an entity's `last_changed` into something a person would say out loud:
 * "for 3 hr", "since 08:40", "20 minutes ago", or an honest refusal.
 *
 * Two rules shape this module.
 *
 * 1. No language is written here. The number and its unit come from
 *    `Intl.NumberFormat` with `style: 'unit'`, and the relative phrase from
 *    `Intl.RelativeTimeFormat`. The translation catalog only supplies the frame
 *    around them ("for {duration}", "since {time}"), so Romanian gets "de 3 ore"
 *    and French "depuis 08:40" without anyone hand-writing a plural rule.
 *
 * 2. A value is shown only when it was measured. `resolveStateDuration` returns
 *    a `restored` result for a state that was merely reinstated when Home
 *    Assistant started, and `unknown` when there is no timestamp at all. Both
 *    are answers, not errors, and the caller must render them as such.
 */

import {
  isRestoredAtStartup,
  type HomeAssistantStartup,
} from './haStartup';

export type StateDurationResult =
  /** The state has demonstrably held since `sinceMs`. */
  | { kind: 'held'; sinceMs: number; durationMs: number }
  /** `last_changed` is Home Assistant's own start-up, so the age is unknown. */
  | { kind: 'restored'; sinceMs: number }
  /** No usable `last_changed` was supplied. */
  | { kind: 'unknown' };

export type ResolveStateDurationInput = {
  /** ISO 8601 string, epoch seconds, epoch milliseconds, or nothing at all. */
  lastChanged?: unknown;
  nowMs: number;
  startup?: HomeAssistantStartup | null;
};

/**
 * A timestamp this far ahead of the clock is skew, not the future. Beyond it
 * the value is not trusted, because a duration cannot be negative.
 */
const FUTURE_TOLERANCE_MS = 60_000;

export function parseLastChangedMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function resolveStateDuration({
  lastChanged,
  nowMs,
  startup,
}: ResolveStateDurationInput): StateDurationResult {
  const sinceMs = parseLastChangedMs(lastChanged);
  if (sinceMs === undefined) return { kind: 'unknown' };
  if (sinceMs > nowMs + FUTURE_TOLERANCE_MS) return { kind: 'unknown' };

  if (isRestoredAtStartup(sinceMs, startup)) {
    return { kind: 'restored', sinceMs };
  }

  return { kind: 'held', sinceMs, durationMs: Math.max(0, nowMs - sinceMs) };
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
/** Averaged, because a calendar month is not a fixed length. */
const MONTH_MS = 30.436875 * DAY_MS;
const YEAR_MS = 365.2425 * DAY_MS;

export type DurationUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/**
 * Picks the coarsest unit that still says something useful. The thresholds sit
 * just under each boundary so "45 minutes" rounds up to "1 hour" rather than
 * reading as "45 minutes" one moment and "1 hour" the next.
 */
export function selectDurationUnit(durationMs: number): { value: number; unit: DurationUnit } {
  const magnitude = Math.abs(durationMs);
  if (magnitude < 45 * SECOND_MS) {
    return { value: Math.round(magnitude / SECOND_MS), unit: 'second' };
  }
  if (magnitude < 45 * MINUTE_MS) {
    return { value: Math.round(magnitude / MINUTE_MS), unit: 'minute' };
  }
  if (magnitude < 22 * HOUR_MS) {
    return { value: Math.round(magnitude / HOUR_MS), unit: 'hour' };
  }
  if (magnitude < 6 * DAY_MS) {
    return { value: Math.round(magnitude / DAY_MS), unit: 'day' };
  }
  if (magnitude < 4 * WEEK_MS) {
    return { value: Math.round(magnitude / WEEK_MS), unit: 'week' };
  }
  if (magnitude < 11 * MONTH_MS) {
    return { value: Math.round(magnitude / MONTH_MS), unit: 'month' };
  }
  return { value: Math.round(magnitude / YEAR_MS), unit: 'year' };
}

/**
 * "3 hr", "2 days", "20 min" — a bare quantity, localised by the platform.
 *
 * `Intl.DurationFormat` would be the obvious tool but is too new to rely on in
 * the WebKit build this runs in, so `NumberFormat` with `style: 'unit'` does
 * the job. It carries the same CLDR plural data, which is what actually
 * matters for Romanian ("1 oră" / "3 ore" / "23 de ore").
 */
export function formatDurationQuantity(
  durationMs: number,
  locale: string,
  unitDisplay: 'short' | 'long' | 'narrow' = 'short',
): string {
  const { value, unit } = selectDurationUnit(durationMs);
  try {
    return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay }).format(value);
  } catch {
    // `style: 'unit'` is universally available in the supported browsers, but a
    // hostile locale tag must not take a card down with it.
    return new Intl.NumberFormat(locale).format(value);
  }
}

/** "20 minutes ago", "yesterday", "acum 3 ore" — entirely from the platform. */
export function formatRelativePast(durationMs: number, locale: string): string {
  const { value, unit } = selectDurationUnit(durationMs);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return formatter.format(-value, unit);
}

/**
 * True when two instants fall on the same calendar day for the viewer, which is
 * what decides whether a clock time alone ("since 08:40") is unambiguous.
 */
export function isSameCalendarDay(firstMs: number, secondMs: number): boolean {
  const first = new Date(firstMs);
  const second = new Date(secondMs);
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

/**
 * How a duration should be phrased. `auto` is what cards should use: a clock
 * time while it is still today, a relative phrase once it is not.
 */
export type DurationPhrasing = 'auto' | 'for' | 'since' | 'ago';

export type DurationPresentation =
  | { kind: 'for'; quantity: string }
  | { kind: 'since'; time: string }
  | { kind: 'ago'; relative: string }
  | { kind: 'now' }
  | { kind: 'restored' }
  | { kind: 'unknown' };

export type PresentDurationInput = {
  result: StateDurationResult;
  nowMs: number;
  locale: string;
  phrasing?: DurationPhrasing;
  /** Injected so the presenter reuses the app's own Intl.DateTimeFormat cache. */
  formatTime: (value: number) => string;
};

/** Below this a duration reads better as "now" than as a count of seconds. */
const JUST_NOW_MS = 45 * SECOND_MS;

/**
 * Chooses the phrasing and produces the platform-formatted fragment the
 * translation frame will wrap. Returns structure rather than a finished string
 * so the caller stays responsible for the catalog lookup.
 */
export function presentStateDuration({
  result,
  nowMs,
  locale,
  phrasing = 'auto',
  formatTime,
}: PresentDurationInput): DurationPresentation {
  if (result.kind === 'unknown') return { kind: 'unknown' };
  if (result.kind === 'restored') return { kind: 'restored' };

  const { durationMs, sinceMs } = result;

  if (phrasing === 'for') {
    return { kind: 'for', quantity: formatDurationQuantity(durationMs, locale) };
  }
  if (phrasing === 'since') {
    return { kind: 'since', time: formatTime(sinceMs) };
  }
  if (phrasing === 'ago') {
    return durationMs < JUST_NOW_MS
      ? { kind: 'now' }
      : { kind: 'ago', relative: formatRelativePast(durationMs, locale) };
  }

  if (durationMs < JUST_NOW_MS) return { kind: 'now' };
  // Still today: a clock time is shorter than a relative phrase and precise.
  if (isSameCalendarDay(sinceMs, nowMs)) return { kind: 'since', time: formatTime(sinceMs) };
  return { kind: 'ago', relative: formatRelativePast(durationMs, locale) };
}
