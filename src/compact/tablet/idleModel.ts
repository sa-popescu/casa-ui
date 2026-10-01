import type { WallTabletNightMode } from '../../services/wallTabletSettings';

/**
 * The rules of wall tablet mode, without React or timers, so they can be
 * tested on their own: when it is night, how old the shown data is, and where
 * the screensaver content sits so that no pixel shows the same thing all day.
 */

/** "23:00" as minutes after midnight; null for anything else. */
export function parseClockTime(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Whether a clock time falls inside [start, end). The window may cross
 * midnight: 23:00 to 07:00 holds 23:30 and 06:59 but not 07:00. A window that
 * starts and ends at the same minute is empty.
 */
export function isWithinClockWindow(minutes: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

export type NightInput = {
  mode: WallTabletNightMode;
  start: string;
  end: string;
  now: Date;
  /** sun.sun's state, when Home Assistant has it. */
  sunState?: string | null;
};

/**
 * Whether the screen should be dimmed now. Following the sun needs sun.sun:
 * without it (not set up, not loaded yet) nothing is dimmed, rather than
 * guessing an hour the owner did not choose.
 */
export function isNightNow({ mode, start, end, now, sunState }: NightInput): boolean {
  if (mode === 'off') return false;
  if (mode === 'sun') return sunState === 'below_horizon';
  const startMinutes = parseClockTime(start);
  const endMinutes = parseClockTime(end);
  if (startMinutes === null || endMinutes === null) return false;
  return isWithinClockWindow(now.getHours() * 60 + now.getMinutes(), startMinutes, endMinutes);
}

/** Milliseconds until the next whole minute, when the clock and the night window change. */
export function msUntilNextMinute(now: number): number {
  const remainder = 60_000 - (now % 60_000);
  return remainder === 0 ? 60_000 : remainder;
}

export type DataAge =
  | { unit: 'now' }
  | { unit: 'minutes'; count: number }
  | { unit: 'hours'; count: number }
  | { unit: 'days'; at: number };

/**
 * How old the data on screen is, for "data from 5 minutes ago": under a
 * minute, whole minutes below an hour, whole hours below a day, then the date.
 * A time in the future (a clock that moved back) reads as now.
 */
export function describeDataAge(now: number, at: number): DataAge {
  const elapsed = Math.max(0, now - at);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return { unit: 'now' };
  if (minutes < 60) return { unit: 'minutes', count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hours', count: hours };
  return { unit: 'days', at };
}

// A fixed walk of offsets, as fractions of the amplitude, visiting the whole
// box before it repeats. Deterministic, so a test can predict it.
const BURN_IN_PATH: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.6, -0.4],
  [-0.5, 0.7],
  [0.9, 0.5],
  [-0.8, -0.6],
  [0.3, 0.9],
  [-0.2, -0.9],
  [1, -0.1],
  [-1, 0.2],
  [0.5, 0.2],
  [-0.4, -0.3],
  [0.1, 0.6],
];

/**
 * Where the screensaver content sits at a step of its walk, in pixels from the
 * centre. The clock moves a little every minute, so the bright digits never
 * stay on the same pixels long enough to mark an OLED or LCD panel.
 */
export function burnInOffset(step: number, amplitude: number): { x: number; y: number } {
  const index = ((Math.trunc(step) % BURN_IN_PATH.length) + BURN_IN_PATH.length) % BURN_IN_PATH.length;
  // The index is reduced modulo the path length just above.
  const [x, y] = BURN_IN_PATH[index]!;
  return { x: Math.round(x * amplitude), y: Math.round(y * amplitude) };
}
