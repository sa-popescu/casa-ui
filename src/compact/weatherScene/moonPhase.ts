import type { HaEntityStateMap } from '../../types/ha';

/**
 * The moon of the night the scene shows: how far it is through its month
 * (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter) and whether it is
 * seen from the southern half of the world, where its lit side is mirrored.
 * Worked out from the date, to a fraction of a day; Home Assistant's moon
 * sensor, where there is one, has the last word on which of its eight phases
 * this is. Pure, so it is tested without a canvas.
 */

export type MoonView = {
  /** 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter, back to 1. */
  phase: number;
  /** Seen from south of the equator: lit on the left while it waxes. */
  south: boolean;
};

const DAY_MS = 86_400_000;
// 2000-01-01 12:00 UTC (J2000.0).
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const RAD = Math.PI / 180;

function wrap(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/**
 * How far the moon is through its month at `time` (ms): the angle between
 * the moon and the sun seen from the Earth, from their low-precision
 * longitudes (the moon's six largest terms), good to about an hour.
 */
export function moonPhaseAt(time: number): number {
  const d = (time - J2000_MS) / DAY_MS;
  // The sun.
  const sunAnomaly = (357.529 + 0.98560028 * d) * RAD;
  const sunLongitude = 280.459 + 0.98564736 * d + 1.915 * Math.sin(sunAnomaly) + 0.02 * Math.sin(2 * sunAnomaly);
  // The moon.
  const moonMean = 218.316 + 13.176396 * d;
  const moonAnomaly = (134.963 + 13.064993 * d) * RAD;
  const elongation = (297.85 + 12.190749 * d) * RAD;
  const latitudeArg = (93.272 + 13.22935 * d) * RAD;
  const moonLongitude = moonMean
    + 6.289 * Math.sin(moonAnomaly)
    + 1.274 * Math.sin(2 * elongation - moonAnomaly)
    + 0.658 * Math.sin(2 * elongation)
    + 0.214 * Math.sin(2 * moonAnomaly)
    - 0.186 * Math.sin(sunAnomaly)
    - 0.114 * Math.sin(2 * latitudeArg);
  return wrap(moonLongitude - sunLongitude, 360) / 360;
}

/** The share of the disc that is lit, 0 at new moon, 1 when full. */
export function moonIllumination(phase: number): number {
  return (1 - Math.cos(2 * Math.PI * phase)) / 2;
}

// Home Assistant's moon sensor names eight phases, cut on a 28-day month
// (homeassistant/components/moon): its days, as fractions of the month.
const SENSOR_PHASES: Readonly<Record<string, readonly [number, number]>> = {
  new_moon: [27.5 / 28, 0.5 / 28],
  waxing_crescent: [0.5 / 28, 6.5 / 28],
  first_quarter: [6.5 / 28, 7.5 / 28],
  waxing_gibbous: [7.5 / 28, 13.5 / 28],
  full_moon: [13.5 / 28, 14.5 / 28],
  waning_gibbous: [14.5 / 28, 20.5 / 28],
  last_quarter: [20.5 / 28, 21.5 / 28],
  waning_crescent: [21.5 / 28, 27.5 / 28],
};

/** How far `phase` is from the span [start, end) on the month's circle, 0 inside it. */
function outside(phase: number, start: number, end: number): number {
  const length = wrap(end - start, 1);
  const into = wrap(phase - start, 1);
  return into < length ? 0 : Math.min(into - length, 1 - into);
}

/**
 * The phase worked out from the date, kept within the one Home Assistant's
 * sensor names (it can be a few hours apart near the edges): a phase outside
 * it moves to the sensor's edge nearest to it. A state the sensor does not
 * have leaves the worked-out phase as it is.
 */
export function agreeWithSensor(phase: number, sensorState: string | undefined): number {
  const span = sensorState ? SENSOR_PHASES[sensorState] : undefined;
  if (!span) return phase;
  const [start, end] = span;
  if (outside(phase, start, end) === 0) return phase;
  const toStart = Math.min(wrap(start - phase, 1), wrap(phase - start, 1));
  const toEnd = Math.min(wrap(end - phase, 1), wrap(phase - end, 1));
  // Just inside the edge, so the sensor's phase is the one drawn.
  return toStart <= toEnd ? wrap(start + 0.001, 1) : wrap(end - 0.001, 1);
}

// The moon integration's sensor, as it is named now and as it was.
export const MOON_SENSOR_IDS = ['sensor.moon_phase', 'sensor.moon'] as const;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The moon over the home at `time`: worked out from the date, kept to Home
 * Assistant's moon sensor where it has one, and mirrored when the home's
 * zone lies south of the equator.
 */
export function moonOver(states: HaEntityStateMap, time: number): MoonView {
  const sensor = MOON_SENSOR_IDS.map((entityId) => states[entityId]?.state).find((state) => state && SENSOR_PHASES[state]);
  const latitude = states['zone.home']?.rawAttributes?.latitude;
  return {
    phase: agreeWithSensor(moonPhaseAt(time), sensor),
    south: finite(latitude) && latitude < 0,
  };
}

// The scene is drawn again for a new moon at most this often (a 96th of the
// month, about seven hours): the moon does not change faster to the eye.
const PHASE_STEPS = 96;

/** The phase rounded to the steps the scene is drawn again at. */
export function roundedPhase(phase: number): number {
  return wrap(Math.round(phase * PHASE_STEPS), PHASE_STEPS) / PHASE_STEPS;
}
