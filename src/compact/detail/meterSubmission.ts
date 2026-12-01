import type { HaEntityState, HaEntityStateMap } from '../../types/ha';

// A supplier's "send the meter index" button, as the Romanian supplier
// integrations name it (Hidroelectrica: button.<x>_trimite_index_<y>). The
// button sends the number held in input_number.<x>_index_<y>, and only while
// sensor.<x>_citire_permisa says the reading window is open. Pressing it
// outside the window, or with no such number, is refused by Home Assistant,
// so the detail asks for the index next to the button and says when it can
// be sent.

export type MeterSubmission = {
  /** The input_number the button sends. */
  indexEntityId: string;
  /** Absent when Home Assistant has no such helper. */
  index?: HaEntityState;
  /** The last index the supplier accepted, if the integration reports it. */
  lastReading?: number;
  unit?: string;
  /** false: the window is closed; undefined: unknown. */
  windowOpen?: boolean;
  /** "22/12/2026 — 26/12/2026", as the supplier writes it. */
  windowPeriod?: string;
};

const BUTTON_PATTERN = /^button\.(.+)_trimite_index_(.+)$/;

function numberOf(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function windowOpenOf(entity: HaEntityState | undefined): boolean | undefined {
  if (!entity) return undefined;
  const state = entity.state.trim().toLowerCase();
  if (state === 'da' || state === 'on' || state === 'true' || state === 'yes') return true;
  if (state === 'nu' || state === 'off' || state === 'false' || state === 'no') return false;
  return undefined;
}

function periodOf(...entities: Array<HaEntityState | undefined>): string | undefined {
  for (const entity of entities) {
    const value = entity?.rawAttributes?.['Perioadă transmitere index'];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

export function findMeterSubmission(entityId: string, states: HaEntityStateMap | undefined): MeterSubmission | null {
  const match = BUTTON_PATTERN.exec(entityId);
  if (!match || !states) return null;
  const [, prefix, register] = match;
  const indexEntityId = `input_number.${prefix}_index_${register}`;
  const index = states[indexEntityId];
  const reading = states[`sensor.${prefix}_index_${register}`];
  const window = states[`sensor.${prefix}_citire_permisa`];
  const unitAttribute = index?.rawAttributes?.unit_of_measurement ?? reading?.rawAttributes?.unit_of_measurement;
  return {
    indexEntityId,
    index,
    lastReading: numberOf(reading?.rawAttributes?.['Ultima citire validată']) ?? numberOf(reading?.state),
    unit: typeof unitAttribute === 'string' && unitAttribute ? unitAttribute : undefined,
    windowOpen: windowOpenOf(window),
    windowPeriod: periodOf(window, reading),
  };
}
