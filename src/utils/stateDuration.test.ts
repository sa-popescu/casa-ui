import { describe, expect, it } from 'vitest';
import {
  formatDurationQuantity,
  formatRelativePast,
  isSameCalendarDay,
  parseLastChangedMs,
  presentStateDuration,
  resolveStateDuration,
  selectDurationUnit,
} from './stateDuration';
import type { HomeAssistantStartup } from './haStartup';

const NOW = Date.parse('2026-09-09T14:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A start-up window shaped like the one measured on the live install: a burst
 * that begins at 09:43:15 and finishes stamping entities 19 seconds later.
 */
const startup: HomeAssistantStartup = {
  startedAtMs: Date.parse('2026-09-09T09:43:15.603Z'),
  settledAtMs: Date.parse('2026-09-09T09:43:34.242Z'),
  entityCount: 754,
  share: 0.968,
  source: 'state-cluster',
};

const formatTime = (value: number) =>
  new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(value);

describe('resolveStateDuration', () => {
  it('reports a state changed seconds ago as held', () => {
    const result = resolveStateDuration({
      lastChanged: new Date(NOW - 12 * SECOND).toISOString(),
      nowMs: NOW,
    });
    expect(result).toEqual({ kind: 'held', sinceMs: NOW - 12 * SECOND, durationMs: 12 * SECOND });
  });

  it('reports a state changed hours ago as held', () => {
    const result = resolveStateDuration({
      lastChanged: new Date(NOW - 3 * HOUR).toISOString(),
      nowMs: NOW,
    });
    expect(result.kind).toBe('held');
    expect(result.kind === 'held' && result.durationMs).toBe(3 * HOUR);
  });

  it('reports a state changed days ago as held', () => {
    const result = resolveStateDuration({
      lastChanged: new Date(NOW - 4 * DAY).toISOString(),
      nowMs: NOW,
    });
    expect(result.kind).toBe('held');
    expect(result.kind === 'held' && result.durationMs).toBe(4 * DAY);
  });

  it('calls a state stamped inside the start-up burst restored, not held', () => {
    // This is the trap the whole feature turns on: without the startup window
    // this same input reports a perfectly plausible "off for 4 hours".
    const result = resolveStateDuration({
      lastChanged: '2026-09-09T09:43:26.582Z',
      nowMs: NOW,
      startup,
    });
    expect(result.kind).toBe('restored');
  });

  it('still reports a genuine change made after the burst settled', () => {
    const result = resolveStateDuration({
      lastChanged: '2026-09-09T09:47:24.000Z',
      nowMs: NOW,
      startup,
    });
    expect(result.kind).toBe('held');
  });

  it('returns unknown when there is no last_changed at all', () => {
    expect(resolveStateDuration({ lastChanged: undefined, nowMs: NOW })).toEqual({ kind: 'unknown' });
    expect(resolveStateDuration({ lastChanged: null, nowMs: NOW })).toEqual({ kind: 'unknown' });
    expect(resolveStateDuration({ lastChanged: '', nowMs: NOW })).toEqual({ kind: 'unknown' });
    expect(resolveStateDuration({ lastChanged: 'not a date', nowMs: NOW })).toEqual({ kind: 'unknown' });
  });

  it('refuses a timestamp far in the future rather than showing a negative age', () => {
    expect(resolveStateDuration({ lastChanged: NOW + 10 * HOUR, nowMs: NOW })).toEqual({
      kind: 'unknown',
    });
  });

  it('accepts epoch seconds, epoch milliseconds and ISO strings alike', () => {
    const target = Date.parse('2026-09-09T12:00:00.000Z');
    expect(parseLastChangedMs(target)).toBe(target);
    expect(parseLastChangedMs(target / 1000)).toBe(target);
    expect(parseLastChangedMs('2026-09-09T12:00:00.000Z')).toBe(target);
  });
});

describe('selectDurationUnit', () => {
  it('picks the coarsest unit that still says something', () => {
    expect(selectDurationUnit(12 * SECOND)).toEqual({ value: 12, unit: 'second' });
    expect(selectDurationUnit(20 * MINUTE)).toEqual({ value: 20, unit: 'minute' });
    expect(selectDurationUnit(3 * HOUR)).toEqual({ value: 3, unit: 'hour' });
    expect(selectDurationUnit(4 * DAY)).toEqual({ value: 4, unit: 'day' });
    expect(selectDurationUnit(14 * DAY)).toEqual({ value: 2, unit: 'week' });
    expect(selectDurationUnit(200 * DAY)).toEqual({ value: 7, unit: 'month' });
    expect(selectDurationUnit(800 * DAY)).toEqual({ value: 2, unit: 'year' });
  });

  it('rounds 50 minutes up to an hour rather than reporting 50 minutes', () => {
    expect(selectDurationUnit(50 * MINUTE)).toEqual({ value: 1, unit: 'hour' });
  });
});

describe('localised formatting', () => {
  it('takes the quantity from Intl in every locale, never from a catalog', () => {
    expect(formatDurationQuantity(3 * HOUR, 'en')).toBe('3 hr');
    // Romanian plural morphology is CLDR's job, not ours.
    expect(formatDurationQuantity(3 * HOUR, 'ro')).toContain('3');
    expect(formatDurationQuantity(3 * HOUR, 'ro')).not.toBe(formatDurationQuantity(3 * HOUR, 'en'));
    expect(formatDurationQuantity(1 * HOUR, 'it')).toContain('1');
  });

  it('takes the relative phrase from Intl and honours numeric: auto', () => {
    expect(formatRelativePast(20 * MINUTE, 'en')).toBe('20 minutes ago');
    expect(formatRelativePast(DAY, 'en')).toBe('yesterday');
    expect(formatRelativePast(3 * HOUR, 'ro')).toBe('acum 3 ore');
    expect(formatRelativePast(3 * HOUR, 'fr')).toBe('il y a 3 heures');
  });

  it('does not treat different days as the same calendar day', () => {
    expect(isSameCalendarDay(NOW, NOW + 60 * MINUTE)).toBe(true);
    expect(isSameCalendarDay(NOW, NOW + 5 * DAY)).toBe(false);
  });
});

describe('presentStateDuration', () => {
  const present = (lastChanged: unknown, phrasing?: 'auto' | 'for' | 'since' | 'ago') =>
    presentStateDuration({
      result: resolveStateDuration({ lastChanged, nowMs: NOW, startup }),
      nowMs: NOW,
      locale: 'en',
      phrasing,
      formatTime,
    });

  it('produces a bare quantity for the "on for 3h" phrasing', () => {
    expect(present(NOW - 3 * HOUR, 'for')).toEqual({ kind: 'for', quantity: '3 hr' });
  });

  it('produces a clock time for the "since 08:40" phrasing', () => {
    expect(present(NOW - 3 * HOUR, 'since')).toEqual({ kind: 'since', time: '11:00 AM' });
  });

  it('produces a relative phrase for the "20 minutes ago" phrasing', () => {
    expect(present(NOW - 20 * MINUTE, 'ago')).toEqual({
      kind: 'ago',
      relative: '20 minutes ago',
    });
  });

  it('prefers a clock time while it is still the same day, and a relative phrase after', () => {
    expect(present(NOW - 3 * HOUR).kind).toBe('since');
    expect(present(NOW - 4 * DAY).kind).toBe('ago');
  });

  it('collapses a change made seconds ago into "now"', () => {
    expect(present(NOW - 5 * SECOND)).toEqual({ kind: 'now' });
  });

  it('refuses to state a duration for a restored state', () => {
    expect(present('2026-09-09T09:43:26.582Z')).toEqual({ kind: 'restored' });
  });

  it('refuses to invent one when there is no timestamp', () => {
    expect(present(undefined)).toEqual({ kind: 'unknown' });
  });
});
