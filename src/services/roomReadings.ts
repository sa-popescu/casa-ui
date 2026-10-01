/**
 * Reading a room entity honestly.
 *
 * Two separate defects on the Rooms page share a root cause: the page turned
 * every unusable entity into the same bare em dash, and it threw away the unit
 * that came with the number.
 *
 * A tile that shows only "—" is worse than no tile, because the four situations
 * behind it need four different reactions from the person looking at it:
 *
 * - the entity is unavailable or unknown right now — the integration is down,
 *   the battery is flat, the device left the network. Actionable.
 * - the entity answers but reports no value for this reading. Nothing to fix
 *   at this end; the reading simply does not exist yet.
 * - the state has not arrived from Home Assistant yet. Wait.
 * - there is a value, and it is either a number with a unit or a piece of text.
 *
 * The consumption route already draws this line (`consumption.value.notMeasured`
 * on every figure that has no measurement); this module is how the Rooms page
 * draws the same one.
 *
 * Nothing here invents a value, a unit or a history. A number is shown only
 * when it was measured.
 */

import type { HaEntityState } from '../types/ha';

/** Home Assistant's two ways of saying "I cannot answer that right now". */
const UNAVAILABLE_STATES = new Set(['unavailable', 'unknown']);

/**
 * States that mean "this reading is empty", as opposed to "this entity is
 * broken". `none` is what several integrations write for an attribute that
 * exists but currently holds nothing.
 */
const EMPTY_STATES = new Set(['', 'none', 'null']);

export type EntityReadingStatus =
  /** A real value arrived: a number, or text the entity itself reports. */
  | 'measured'
  /** Home Assistant says unavailable or unknown. */
  | 'unavailable'
  /** The entity answers, but this reading holds nothing. */
  | 'noValue'
  /** No state has reached the browser yet. */
  | 'loading';

export type EntityReading = {
  entityId: string;
  status: EntityReadingStatus;
  /** Present only when a number was measured. Never a placeholder. */
  value: number | null;
  /** Present when the reading is text rather than a number. */
  text: string | null;
  /** The unit the entity itself reports. Never inferred from the value. */
  unit: string | null;
};

function trimToNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The unit, read from the entity and nowhere else.
 *
 * `HaEntityState.unit` is what `mapHassEntitiesToMock` fills in from
 * `unit_of_measurement`, but states built anywhere else in the app carry the
 * attribute and not the field, and a few integrations only publish
 * `native_unit_of_measurement`. All three are the entity's own claim about
 * itself, so all three are read; nothing else is.
 */
export function resolveEntityUnit(state: HaEntityState | undefined): string | null {
  if (!state) return null;
  return (
    trimToNull(state.unit) ??
    trimToNull(state.rawAttributes?.unit_of_measurement) ??
    trimToNull(state.rawAttributes?.native_unit_of_measurement)
  );
}

function resolveNumber(state: HaEntityState): number | null {
  if (typeof state.numericValue === 'number' && Number.isFinite(state.numericValue)) {
    return state.numericValue;
  }
  // `numericValue` is only filled in for strictly numeric states, so a value
  // that arrives as "21.5 " or "-3" and nothing else is still a measurement.
  const raw = trimToNull(state.state);
  if (raw === null) return null;
  if (!/^[-+]?\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Classifies one entity's current reading. Pure, and it never guesses. */
export function resolveEntityReading(
  entityId: string,
  state: HaEntityState | undefined,
): EntityReading {
  if (!state) {
    return { entityId, status: 'loading', value: null, text: null, unit: null };
  }

  const unit = resolveEntityUnit(state);
  const rawState = typeof state.state === 'string' ? state.state.trim() : '';
  const normalized = rawState.toLowerCase();

  if (UNAVAILABLE_STATES.has(normalized)) {
    // The unit survives an outage: it says what the tile measures, which is
    // exactly what the reader needs in order to decide whether to care.
    return { entityId, status: 'unavailable', value: null, text: null, unit };
  }

  if (EMPTY_STATES.has(normalized)) {
    return { entityId, status: 'noValue', value: null, text: null, unit };
  }

  const value = resolveNumber(state);
  if (value !== null) {
    return { entityId, status: 'measured', value, text: null, unit };
  }

  const text = trimToNull(state.stateLabel) ?? trimToNull(state.state);
  if (text === null) {
    return { entityId, status: 'noValue', value: null, text: null, unit };
  }
  return { entityId, status: 'measured', value: null, text, unit };
}

/**
 * ISO 8601 with a time and a zone: the form Home Assistant uses for every
 * `timestamp` sensor, "2026-09-10T01:13:54+00:00". Anything else stays text.
 */
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** Epoch milliseconds of a text reading that is a timestamp, or null. */
export function parseReadingTimestamp(text: string | null): number | null {
  if (!text || !ISO_TIMESTAMP.test(text)) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Formats a measured number for a one-line readout.
 *
 * The precision is the one the entity published: an integer stays an integer,
 * and anything else keeps a single decimal, which is as much as fits on a strip
 * row on a phone. No rounding is applied that would change the reading's
 * meaning, and no value is padded to look more precise than it is.
 */
export function formatReadingNumber(value: number, formatNumber?: (value: number) => string) {
  const rounded = Number.isInteger(value) ? value : Math.round(value * 10) / 10;
  return formatNumber ? formatNumber(rounded) : `${rounded}`;
}

// ─── Names that survive a narrow column ──────────────────────────────────────

export type LabelledEntity = {
  entityId: string;
  /** The entity's friendly name, exactly as Home Assistant reports it. */
  name: string;
};

export type DisambiguatedLabel = {
  entityId: string;
  /** What the tile shows. Shorter than `fullName` only when it had to be. */
  label: string;
  /** Always the untouched friendly name, for the tooltip and the label. */
  fullName: string;
};

/** Words, with punctuation kept as its own token so " - " does not vanish. */
function toWords(value: string) {
  return value.trim().split(/\s+/).filter(Boolean);
}

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** How many leading words two word lists share. */
function commonPrefixLength(left: string[], right: string[]) {
  let index = 0;
  for (const word of left) {
    const other = right[index];
    if (other === undefined || word.toLowerCase() !== other.toLowerCase()) break;
    index += 1;
  }
  return index;
}

/**
 * The shortest suffix of an entity id that still tells two entities apart:
 * `sensor.socket_ozone_power` against `sensor.socket_ozone_current` yields
 * "Power" and "Current".
 */
function objectIdTail(entityId: string) {
  const objectId = entityId.split('.').slice(1).join('.') || entityId;
  const parts = objectId.split('_').filter(Boolean);
  const tail = parts.at(-1) ?? objectId;
  return tail.charAt(0).toLocaleUpperCase() + tail.slice(1);
}

const MIN_SHARED_PREFIX_WORDS = 2;
const MIN_REMAINDER_LENGTH = 2;

/**
 * Makes the labels of one group distinguishable from each other.
 *
 * The failure this fixes is specific and was visible on the real device: three
 * tiles in a row all reading "Socket - OzonePuri…", because the three entities
 * of one plug share a long name and differ only in the last word, which is
 * exactly the word the column was too narrow to show. Three tiles that read the
 * same string are three unusable tiles.
 *
 * The rule: inside a group, entities whose names share a leading run of at
 * least two words have that run removed, so what is left is the part that
 * differs. It is applied only when every remainder is non-empty, at least two
 * characters long and distinct from its siblings — that keeps "Hol Lumina 1"
 * and "Hol Lumina 2" intact rather than reducing them to "1" and "2", where the
 * shared part carried the meaning and the difference is a bare ordinal.
 *
 * Whatever happens, the untouched name comes back in `fullName` and belongs in
 * the tooltip and the accessible name: nothing is hidden, only re-ordered so
 * the distinguishing half is the half that survives truncation.
 */
export function disambiguateEntityLabels(
  entities: readonly LabelledEntity[],
): DisambiguatedLabel[] {
  const result = entities.map((entity) => ({
    entityId: entity.entityId,
    label: entity.name.trim(),
    fullName: entity.name.trim(),
  }));

  if (result.length < 2) return result;

  // Cluster by the first two words: entities that do not even start alike were
  // never at risk of colliding, and shortening them would only lose meaning.
  const clusters = new Map<string, DisambiguatedLabel[]>();
  result.forEach((entry) => {
    const words = toWords(entry.fullName);
    if (words.length <= MIN_SHARED_PREFIX_WORDS) return;
    const key = words
      .slice(0, MIN_SHARED_PREFIX_WORDS)
      .map((word) => word.toLowerCase())
      .join(' ');
    const bucket = clusters.get(key);
    if (bucket) bucket.push(entry);
    else clusters.set(key, [entry]);
  });

  clusters.forEach((entries) => {
    const members = entries.map((entry) => ({ entry, words: toWords(entry.fullName) }));
    const [first, ...others] = members;
    if (!first || others.length === 0) return;
    let shared = first.words.length;
    for (const other of others) {
      shared = Math.min(shared, commonPrefixLength(first.words, other.words));
    }
    if (shared < MIN_SHARED_PREFIX_WORDS) return;

    const renamed = members.map(({ entry, words }) => ({ entry, remainder: words.slice(shared).join(' ').trim() }));
    const usable =
      renamed.every(({ remainder }) => remainder.length >= MIN_REMAINDER_LENGTH) &&
      new Set(renamed.map(({ remainder }) => normalizeName(remainder))).size === renamed.length;
    if (!usable) return;

    renamed.forEach(({ entry, remainder }) => {
      entry.label = remainder;
    });
  });

  // Anything still identical after that falls back to the one thing Home
  // Assistant guarantees is unique: the entity id.
  const countByLabel = new Map<string, number>();
  result.forEach((entry) => {
    const key = normalizeName(entry.label);
    countByLabel.set(key, (countByLabel.get(key) ?? 0) + 1);
  });
  result.forEach((entry) => {
    if ((countByLabel.get(normalizeName(entry.label)) ?? 0) < 2) return;
    entry.label = `${entry.label} · ${objectIdTail(entry.entityId)}`;
  });

  return result;
}

/**
 * Whether Home Assistant is recording this entity into long-term statistics.
 *
 * `state_class` is the entity's own declaration that its values form a series
 * worth keeping, which is the only honest answer available to the frontend to
 * the question "does this reading have a history worth opening". An entity
 * without it may still have a recorder history, but nothing in the state says
 * so, and offering an expander that opens an empty chart would be a promise the
 * data cannot keep.
 */
export function hasRecordedHistory(state: HaEntityState | undefined) {
  const stateClass = trimToNull(state?.rawAttributes?.state_class);
  return stateClass !== null;
}
