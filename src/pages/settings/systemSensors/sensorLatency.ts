// Latency readings: converting them to milliseconds, refusing failure
// sentinels, and picking the best believable sensor.

import { compareMatches } from './pickSystemSensors';
import { entityUnit, parseNumericState } from './sensorEntityRead';
import type { SystemSensorMatch } from './systemSensorKinds';

/**
 * Anything slower than a minute is not a round trip but a failure sentinel:
 * speedtest.net reports 1 800 000 ms when its ping did not complete.
 */
export const MAX_PLAUSIBLE_LATENCY_MS = 60_000;

/** Converts a latency reading to milliseconds, or null when it is not believable. */
export function normalizeLatencyMs(value: number | null, unit: string): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  const normalizedUnit = unit.trim().toLowerCase();
  const ms =
    normalizedUnit === 's'
      ? value * 1000
      : normalizedUnit === 'us' || normalizedUnit === 'µs' || normalizedUnit === 'μs'
        ? value / 1000
        : value;
  return ms > 0 && ms <= MAX_PLAUSIBLE_LATENCY_MS ? ms : null;
}

export type LatencyPick = {
  match: SystemSensorMatch;
  ms: number;
};

/**
 * The best believable latency: a dedicated sensor (ping integration first),
 * then a speed test's ping as a last resort. A sensor whose current value is a
 * failure sentinel is skipped rather than shown.
 */
export function pickLatencySensor(matches: SystemSensorMatch[]): LatencyPick | null {
  for (const kind of ['latency', 'speedPing'] as const) {
    const candidates = matches.filter((match) => match.kind === kind).sort(compareMatches);
    for (const match of candidates) {
      const ms = normalizeLatencyMs(parseNumericState(match.entity), entityUnit(match.entity));
      if (ms !== null) {
        return { match, ms };
      }
    }
  }
  return null;
}
