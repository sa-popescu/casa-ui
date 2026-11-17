import type { ReplacedEntry } from '../../../services/consumablesProtocol';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { isOff } from '../appliances/controls/entityValues';
import type { Consumable } from '../profiles/profileTypes';

/**
 * An appliance's consumables, without React: which ones it has (its kind's,
 * less the ones it leaves out, then its own), when each was last replaced
 * (the integration's sensor, custom_components/casaui/consumables.py), and
 * where each stands now: fine, soon, due, or not known.
 */

const DAY = 24 * 60 * 60 * 1000;
// "Soon" a week before it is due, unless the consumable says otherwise.
export const DEFAULT_SOON_DAYS = 7;

export type { ReplacedEntry };
/** By device id, then consumable id. */
export type ReplacedDates = Record<string, Record<string, ReplacedEntry>>;

export type ResolvedConsumable = {
  consumable: Consumable;
  source: 'kind' | 'device';
  // The sensor it reads on this device; null for one kept by time.
  sensorEntityId: string | null;
};

export type ConsumableState =
  // By time, never marked replaced: nothing to count from.
  | { measure: 'time'; level: 'unknown' }
  | { measure: 'time'; level: 'ok' | 'soon' | 'due'; replaced: ReplacedEntry; dueAt: number; left: number }
  | { measure: 'sensor'; level: 'ok' | 'due' | 'unknown'; value: number | null; unit: string | null; percent: number | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The consumables an appliance has, in order: its kind's, less the ones it
 * leaves out, then its own. One that reads a sensor the device does not
 * have is left out; one kept by time is always there.
 */
export function resolveConsumables({
  kindConsumables,
  slots,
  deviceEntityIds,
  hidden,
  deviceConsumables,
}: {
  kindConsumables: readonly Consumable[] | undefined;
  slots: Readonly<Record<string, readonly { entityId: string }[]>>;
  deviceEntityIds: ReadonlySet<string>;
  hidden?: readonly string[];
  deviceConsumables?: readonly Consumable[];
}): ResolvedConsumable[] {
  const left = new Set(hidden ?? []);
  const sensorOf = (consumable: Consumable): string | null | undefined => {
    if (!consumable.sensor) return null;
    if ('slot' in consumable.sensor) return slots[consumable.sensor.slot]?.[0]?.entityId;
    return deviceEntityIds.has(consumable.sensor.entity) ? consumable.sensor.entity : undefined;
  };
  const resolve = (source: ResolvedConsumable['source']) => (consumable: Consumable): ResolvedConsumable[] => {
    const sensorEntityId = sensorOf(consumable);
    return sensorEntityId === undefined ? [] : [{ consumable, source, sensorEntityId }];
  };
  const fromKind = (kindConsumables ?? []).filter((consumable) => !left.has(consumable.id)).flatMap(resolve('kind'));
  // A device's own never take the id of one of its kind's: the dates are kept by id.
  const kindIds = new Set((kindConsumables ?? []).map((consumable) => consumable.id));
  const own = (deviceConsumables ?? []).filter((consumable) => !kindIds.has(consumable.id)).flatMap(resolve('device'));
  return [...fromKind, ...own];
}

/** When it is due: the interval added to the last replacement, months by the calendar. */
export function dueAt(replacedAt: number, every: NonNullable<Consumable['every']>): number {
  if (every.unit === 'days') return replacedAt + every.amount * DAY;
  if (every.unit === 'weeks') return replacedAt + every.amount * 7 * DAY;
  const date = new Date(replacedAt);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + every.amount);
  // The 31st of a month with 30 days is its last day, not the 1st of the next.
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date.getTime();
}

// Off, unknown, unavailable, empty or missing count as off.
function isOn(state: string | undefined) {
  return state !== undefined && state.trim() !== '' && !isOff(state);
}

/** Where one consumable of one device stands now. */
export function consumableState(
  resolved: ResolvedConsumable,
  deviceId: string,
  replaced: ReplacedDates,
  states: HaEntityStateMap,
  now: number,
): ConsumableState {
  const { consumable, sensorEntityId } = resolved;
  if (consumable.every) {
    const entry = replaced[deviceId]?.[consumable.id];
    if (!entry) return { measure: 'time', level: 'unknown' };
    const due = dueAt(entry.at, consumable.every);
    const span = Math.max(due - entry.at, DAY);
    // Never "soon" for more than half the interval: a weekly one is not always soon.
    const soonWindow = Math.min((consumable.soonDays ?? DEFAULT_SOON_DAYS) * DAY, span / 2);
    const level = now >= due ? 'due' : due - now <= soonWindow ? 'soon' : 'ok';
    return { measure: 'time', level, replaced: entry, dueAt: due, left: Math.min(1, Math.max(0, (due - now) / span)) };
  }
  const state = sensorEntityId ? states[sensorEntityId] : undefined;
  if (!state || state.state === 'unavailable' || state.state === 'unknown') {
    return { measure: 'sensor', level: 'unknown', value: null, unit: null, percent: null };
  }
  if (consumable.below === undefined) {
    return { measure: 'sensor', level: isOn(state.state) ? 'due' : 'ok', value: null, unit: null, percent: null };
  }
  const value = state.state.trim() ? Number(state.state) : Number.NaN;
  if (!Number.isFinite(value)) return { measure: 'sensor', level: 'unknown', value: null, unit: null, percent: null };
  const unit = typeof state.rawAttributes?.unit_of_measurement === 'string' ? state.rawAttributes.unit_of_measurement : null;
  return {
    measure: 'sensor',
    level: value <= consumable.below ? 'due' : 'ok',
    value,
    unit,
    percent: unit === '%' ? Math.min(100, Math.max(0, value)) : null,
  };
}

// ── The integration's sensor ────────────────────────────────────────────────

/**
 * The integration's consumables sensor: Casa UI's own (platform casaui) with
 * the `replaced` attribute. Found by that, not by its id, which the
 * household may rename and which follows Home Assistant's language.
 */
export function consumablesSensorId(entities: readonly HaEntityRegistryEntry[], states: HaEntityStateMap): string | null {
  const found = entities.find(
    (entry) => entry.platform === 'casaui' && entry.entityId.startsWith('sensor.') && isRecord(states[entry.entityId]?.rawAttributes?.replaced),
  );
  return found?.entityId ?? null;
}

const DEVICE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const CONSUMABLE_ID = /^[a-z0-9_]{1,24}$/;

/** The sensor's `replaced` attribute, checked entry by entry. */
export function parseReplacedDates(value: unknown): ReplacedDates {
  const dates: ReplacedDates = Object.create(null) as ReplacedDates;
  if (!isRecord(value)) return dates;
  Object.entries(value).forEach(([deviceId, consumables]) => {
    if (!DEVICE_ID.test(deviceId) || !isRecord(consumables)) return;
    const kept: Record<string, ReplacedEntry> = Object.create(null) as Record<string, ReplacedEntry>;
    Object.entries(consumables).forEach(([consumableId, entry]) => {
      if (!CONSUMABLE_ID.test(consumableId) || !isRecord(entry) || typeof entry.at !== 'string') return;
      const at = Date.parse(entry.at);
      if (Number.isFinite(at)) kept[consumableId] = { at, by: typeof entry.by === 'string' ? entry.by : '' };
    });
    if (Object.keys(kept).length > 0) dates[deviceId] = kept;
  });
  return dates;
}

/** The dates as every screen reads them now; empty while the integration has no sensor. */
export function replacedDatesOf(entities: readonly HaEntityRegistryEntry[], states: HaEntityStateMap): ReplacedDates {
  const sensorId = consumablesSensorId(entities, states);
  return parseReplacedDates(sensorId ? states[sensorId]?.rawAttributes?.replaced : null);
}
