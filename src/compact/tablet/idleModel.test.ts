import { describe, expect, it } from 'vitest';
import { burnInOffset, describeDataAge, isNightNow, isWithinClockWindow, msUntilNextMinute, parseClockTime } from './idleModel';

const at = (hours: number, minutes: number) => new Date(2026, 8, 30, hours, minutes, 0);

describe('night window', () => {
  it('reads clock times', () => {
    expect(parseClockTime('23:00')).toBe(23 * 60);
    expect(parseClockTime('07:05')).toBe(7 * 60 + 5);
    expect(parseClockTime('7:05')).toBeNull();
    expect(parseClockTime('24:00')).toBeNull();
  });

  it('handles a window across midnight', () => {
    const start = 23 * 60;
    const end = 7 * 60;
    expect(isWithinClockWindow(23 * 60, start, end)).toBe(true);
    expect(isWithinClockWindow(2 * 60, start, end)).toBe(true);
    expect(isWithinClockWindow(6 * 60 + 59, start, end)).toBe(true);
    expect(isWithinClockWindow(7 * 60, start, end)).toBe(false);
    expect(isWithinClockWindow(12 * 60, start, end)).toBe(false);
  });

  it('handles a window within one day, and an empty one', () => {
    expect(isWithinClockWindow(14 * 60, 13 * 60, 15 * 60)).toBe(true);
    expect(isWithinClockWindow(15 * 60, 13 * 60, 15 * 60)).toBe(false);
    expect(isWithinClockWindow(10 * 60, 10 * 60, 10 * 60)).toBe(false);
  });

  it('dims by the clock, by the sun, or never', () => {
    const hours = { start: '23:00', end: '07:00' };
    expect(isNightNow({ mode: 'window', ...hours, now: at(23, 30) })).toBe(true);
    expect(isNightNow({ mode: 'window', ...hours, now: at(8, 0) })).toBe(false);
    expect(isNightNow({ mode: 'off', ...hours, now: at(23, 30) })).toBe(false);
    expect(isNightNow({ mode: 'sun', ...hours, now: at(12, 0), sunState: 'below_horizon' })).toBe(true);
    expect(isNightNow({ mode: 'sun', ...hours, now: at(23, 30), sunState: 'above_horizon' })).toBe(false);
    // Without sun.sun nothing is guessed.
    expect(isNightNow({ mode: 'sun', ...hours, now: at(23, 30), sunState: null })).toBe(false);
  });

  it('waits for the next whole minute', () => {
    expect(msUntilNextMinute(60_000 * 10)).toBe(60_000);
    expect(msUntilNextMinute(60_000 * 10 + 45_000)).toBe(15_000);
  });
});

describe('describeDataAge', () => {
  const now = Date.UTC(2026, 8, 30, 12, 0, 0);

  it('says under a minute, minutes, hours, then the date', () => {
    expect(describeDataAge(now, now - 20_000)).toEqual({ unit: 'now' });
    expect(describeDataAge(now, now - 5 * 60_000)).toEqual({ unit: 'minutes', count: 5 });
    expect(describeDataAge(now, now - 59 * 60_000)).toEqual({ unit: 'minutes', count: 59 });
    expect(describeDataAge(now, now - 3 * 3_600_000)).toEqual({ unit: 'hours', count: 3 });
    expect(describeDataAge(now, now - 30 * 3_600_000)).toEqual({ unit: 'days', at: now - 30 * 3_600_000 });
  });

  it('reads a time in the future as now', () => {
    expect(describeDataAge(now, now + 120_000)).toEqual({ unit: 'now' });
  });
});

describe('burnInOffset', () => {
  it('stays inside the amplitude and moves from one step to the next', () => {
    const offsets = Array.from({ length: 24 }, (_, step) => burnInOffset(step, 28));
    for (const offset of offsets) {
      expect(Math.abs(offset.x)).toBeLessThanOrEqual(28);
      expect(Math.abs(offset.y)).toBeLessThanOrEqual(28);
    }
    for (let step = 1; step < offsets.length; step += 1) {
      expect(offsets[step]).not.toEqual(offsets[step - 1]);
    }
    // Deterministic, and it repeats.
    expect(burnInOffset(12, 28)).toEqual(burnInOffset(0, 28));
    expect(burnInOffset(-1, 28)).toEqual(burnInOffset(11, 28));
  });
});
