// Reads plain values off one Home Assistant entity: its unit, device class,
// whether the state is usable, its number and its point in time.

import type { HaEntityState } from '../../../types/ha';
import { text } from './sensorText';

const UNAVAILABLE_STATES = new Set(['', 'unknown', 'unavailable', 'none', 'null']);

export function entityUnit(entity: HaEntityState): string {
  return text(entity.unit) || text(entity.rawAttributes?.unit_of_measurement);
}

export function entityDeviceClass(entity: HaEntityState): string {
  return text(entity.rawAttributes?.device_class).toLowerCase();
}

export function isUsableState(entity: HaEntityState): boolean {
  return !UNAVAILABLE_STATES.has(text(entity.state).toLowerCase());
}

export function parseNumericState(entity: HaEntityState): number | null {
  if (typeof entity.numericValue === 'number' && Number.isFinite(entity.numericValue)) {
    return entity.numericValue;
  }
  const raw = text(entity.state);
  if (!raw) {
    return null;
  }
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * A point in time from a timestamp sensor or an input_datetime helper, in ms.
 * input_datetime states have no zone ("2026-09-28 14:03:00"), so its own
 * `timestamp` attribute, already in epoch seconds, is preferred.
 */
export function resolveTimestampMs(entity: HaEntityState): number | null {
  const epochSeconds = entity.rawAttributes?.timestamp;
  if (typeof epochSeconds === 'number' && Number.isFinite(epochSeconds) && epochSeconds > 0) {
    return epochSeconds * 1000;
  }
  const raw = text(entity.state);
  if (!raw || UNAVAILABLE_STATES.has(raw.toLowerCase())) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return null;
  }
  const parsed = Date.parse(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : null;
}
