import type { HaArea } from '../hooks/useHaLiveConnection';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/**
 * The last home this device showed, kept so that a wall tablet that reloads
 * (a crash, an update, a power cut) draws the last known states at once and
 * marks them as old until Home Assistant answers.
 *
 * Only what the screen showed and nothing that could open a door: each
 * entity's state, its name and the few readings a tile or the screensaver
 * prints (a temperature, a brightness, a position). No pictures or media
 * URLs (they carry access tokens), no locations, codes, tokens or user ids.
 * The layout is already kept on this device by dashboardStorage.ts; this adds
 * the states and the rooms' names and climate sensors.
 */

export const LAST_KNOWN_HOME_STORAGE_KEY = 'casaui.lastKnownHome.v1';
const LAST_KNOWN_HOME_VERSION = 1;

/**
 * About 400 KB of text at most. localStorage is shared with Home Assistant's
 * own frontend on the same origin (about 5 MB in all), so the cache stays a
 * small guest there; a home that does not fit keeps names and states only,
 * and one that still does not fit is not cached at all.
 */
export const LAST_KNOWN_HOME_MAX_CHARS = 400_000;

/** Older than this, the snapshot says more about the past than about the home. */
export const LAST_KNOWN_HOME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type LastKnownHome = {
  version: typeof LAST_KNOWN_HOME_VERSION;
  /** When the states were last confirmed by Home Assistant. */
  savedAt: number;
  states: HaEntityStateMap;
  areas: HaArea[];
};

// The attributes a tile, a room header or the screensaver reads. Anything not
// listed here is left out, which is what keeps tokens and locations away.
const KEPT_ATTRIBUTES = new Set([
  'friendly_name',
  'unit_of_measurement',
  'device_class',
  'state_class',
  'icon',
  'supported_features',
  'temperature',
  'current_temperature',
  'target_temp_low',
  'target_temp_high',
  'target_temp_step',
  'min_temp',
  'max_temp',
  'hvac_action',
  'humidity',
  'current_humidity',
  'percentage',
  'preset_mode',
  'current_position',
  'current_tilt_position',
  'brightness',
  'media_title',
  'operation_mode',
  'battery_level',
  'temperature_unit',
  'wind_speed',
  'wind_speed_unit',
  'apparent_temperature',
  // The family sensor's words for today, so the glance keeps them offline.
  'today_text',
]);

// The mapped fields worth keeping: plain values, never a URL.
const KEPT_FIELDS: ReadonlyArray<keyof HaEntityState> = [
  'numericValue',
  'unit',
  'supportedFeatures',
  'targetValue',
  'currentValue',
  'brightness',
  'toggleOn',
  'progress',
  'stateLabel',
  'hvacMode',
  'hvacAction',
  'minTemp',
  'maxTemp',
  'targetTempStep',
  'targetTempLow',
  'targetTempHigh',
  'precision',
  'currentHumidity',
  'targetHumidity',
  'presetMode',
  'fanMode',
  'humidity',
  'windSpeed',
];

function isPlainValue(value: unknown): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

// Strings longer than this are not a reading (a JSON blob, a long text).
const MAX_ATTRIBUTE_TEXT = 200;

/** The part of an entity the cache keeps. `minimal` keeps its state and name only. */
export function projectEntityForCache(entity: HaEntityState, minimal = false): HaEntityState {
  const projected: HaEntityState = { state: String(entity.state ?? '') };
  const rawAttributes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entity.rawAttributes ?? {})) {
    if (minimal && key !== 'friendly_name') continue;
    if (!KEPT_ATTRIBUTES.has(key) || !isPlainValue(value)) continue;
    if (typeof value === 'string' && value.length > MAX_ATTRIBUTE_TEXT) continue;
    rawAttributes[key] = value;
  }
  if (Object.keys(rawAttributes).length > 0) projected.rawAttributes = rawAttributes;
  if (minimal) return projected;
  const target = projected as unknown as Record<string, unknown>;
  for (const field of KEPT_FIELDS) {
    const value = entity[field];
    if (isPlainValue(value)) target[field] = value;
  }
  return projected;
}

function projectArea(area: HaArea): HaArea {
  const projected: HaArea = { area_id: area.area_id, name: area.name };
  if (Array.isArray(area.aliases)) projected.aliases = area.aliases.filter((alias) => typeof alias === 'string');
  if (area.floor_id !== undefined) projected.floor_id = area.floor_id;
  if (area.icon !== undefined) projected.icon = area.icon;
  if (area.temperature_entity_id !== undefined) projected.temperature_entity_id = area.temperature_entity_id;
  if (area.humidity_entity_id !== undefined) projected.humidity_entity_id = area.humidity_entity_id;
  // area.picture is a URL: left out.
  return projected;
}

/** The snapshot of the given entities (the ones the screen shows) and the rooms. */
export function buildLastKnownHome({
  states,
  entityIds,
  areas,
  savedAt,
  minimal = false,
}: {
  states: HaEntityStateMap;
  entityIds: Iterable<string>;
  areas: readonly HaArea[];
  savedAt: number;
  minimal?: boolean;
}): LastKnownHome {
  const projected: HaEntityStateMap = {};
  for (const entityId of entityIds) {
    const entity = states[entityId];
    if (entity) projected[entityId] = projectEntityForCache(entity, minimal);
  }
  return { version: LAST_KNOWN_HOME_VERSION, savedAt, states: projected, areas: areas.map(projectArea) };
}

/**
 * The text to store, within the size cap: the full snapshot, else names and
 * states only, else null (nothing is stored).
 */
export function serializeLastKnownHome(
  snapshot: LastKnownHome,
  maxChars = LAST_KNOWN_HOME_MAX_CHARS,
): string | null {
  const full = JSON.stringify(snapshot);
  if (full.length <= maxChars) return full;
  const minimalStates: HaEntityStateMap = {};
  for (const [entityId, entity] of Object.entries(snapshot.states)) {
    minimalStates[entityId] = projectEntityForCache(entity, true);
  }
  const minimal = JSON.stringify({ ...snapshot, states: minimalStates });
  return minimal.length <= maxChars ? minimal : null;
}

/** Stores the snapshot. False when it is too big or the browser refused it. */
export function saveLastKnownHome(
  snapshot: LastKnownHome,
  storage: Storage | null = getSafeStorage(),
  maxChars = LAST_KNOWN_HOME_MAX_CHARS,
): boolean {
  const text = serializeLastKnownHome(snapshot, maxChars);
  if (text === null) {
    // Too big for the cap: an older snapshot would be misleading now.
    safeRemoveItem(storage, LAST_KNOWN_HOME_STORAGE_KEY);
    return false;
  }
  return safeSetItem(storage, LAST_KNOWN_HOME_STORAGE_KEY, text);
}

function isEntityLike(value: unknown): value is HaEntityState {
  return Boolean(value) && typeof value === 'object' && typeof (value as { state?: unknown }).state === 'string';
}

function isAreaLike(value: unknown): value is HaArea {
  if (!value || typeof value !== 'object') return false;
  const area = value as { area_id?: unknown; name?: unknown };
  return typeof area.area_id === 'string' && typeof area.name === 'string';
}

/** Checks a stored value; null when it is not a snapshot this version wrote. */
export function parseLastKnownHome(raw: unknown): LastKnownHome | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  if (source.version !== LAST_KNOWN_HOME_VERSION) return null;
  if (typeof source.savedAt !== 'number' || !Number.isFinite(source.savedAt)) return null;
  if (!source.states || typeof source.states !== 'object' || Array.isArray(source.states)) return null;
  const states: HaEntityStateMap = {};
  for (const [entityId, entity] of Object.entries(source.states as Record<string, unknown>)) {
    // Projected again on the way in: whatever was stored, only the kept fields reach the app.
    if (isEntityLike(entity)) states[entityId] = projectEntityForCache(entity);
  }
  const areas = Array.isArray(source.areas) ? source.areas.filter(isAreaLike).map(projectArea) : [];
  return { version: LAST_KNOWN_HOME_VERSION, savedAt: source.savedAt, states, areas };
}

/** This device's last known home, unless there is none or it is too old. */
export function loadLastKnownHome(
  storage: Storage | null = getSafeStorage(),
  now = Date.now(),
  maxAgeMs = LAST_KNOWN_HOME_MAX_AGE_MS,
): LastKnownHome | null {
  const text = safeGetItem(storage, LAST_KNOWN_HOME_STORAGE_KEY);
  if (!text) return null;
  let parsed: LastKnownHome | null;
  try {
    parsed = parseLastKnownHome(JSON.parse(text));
  } catch {
    parsed = null;
  }
  if (!parsed || now - parsed.savedAt > maxAgeMs || Object.keys(parsed.states).length === 0) return null;
  return parsed;
}

export function clearLastKnownHome(storage: Storage | null = getSafeStorage()) {
  safeRemoveItem(storage, LAST_KNOWN_HOME_STORAGE_KEY);
}
