import type { MicroWidget, Widget } from '../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import { compactKindForEntity } from './CompactDeviceSheet';
import { isLinkableEntity, linkedEntityIds } from './linkedEntities';

export { linkedEntityIds };

// What the compact card settings offer, and the rules behind each choice. The
// old builder's grid sizes and variants are gone: the compact Home lays cards
// out by itself, so only what a card shows or how it behaves is left.

export type EntityOption = { value: string; label: string };

// The activity lists of a lock and an alarm: how many changes they show and
// how far back they look, within what Home Assistant's logbook serves well.
export const DEFAULT_ACTIVITY_ENTRIES = 6;
export const DEFAULT_ACTIVITY_HOURS = 24;
export const ACTIVITY_ENTRY_OPTIONS = [3, 6, 10, 15, 20, 30] as const;
export const ACTIVITY_HOUR_OPTIONS = [6, 12, 24, 48, 72, 168] as const;
const MIN_ACTIVITY_ENTRIES = 1;
const MAX_ACTIVITY_ENTRIES = 30;
const MIN_ACTIVITY_HOURS = 1;
const MAX_ACTIVITY_HOURS = 168;

// Stored codes keep the lengths the builder allowed.
export const MAX_HA_CODE_LENGTH = 24;
export const MAX_EXTRA_CODE_LENGTH = 12;

export const WEATHER_MAX_FORECAST_DAYS = 7;
export const WEATHER_DEFAULT_FORECAST_DAYS = 4;

export function clampActivityEntries(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_ACTIVITY_ENTRIES;
  return Math.min(MAX_ACTIVITY_ENTRIES, Math.max(MIN_ACTIVITY_ENTRIES, Math.round(value)));
}

export function clampActivityHours(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_ACTIVITY_HOURS;
  return Math.min(MAX_ACTIVITY_HOURS, Math.max(MIN_ACTIVITY_HOURS, Math.round(value)));
}

function friendlyName(entityId: string, entity: MockEntityState | undefined) {
  const raw = entity?.rawAttributes?.friendly_name;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : entityId;
}

function stringAttribute(entity: MockEntityState | undefined, key: string) {
  const raw = entity?.rawAttributes?.[key];
  return typeof raw === 'string' ? raw : undefined;
}

// Entities as a picker lists them: by name, and with the entity id beside a
// name that two of them share, so the owner can tell them apart.
export function toEntityOptions(states: MockEntityStateMap, entityIds: string[]): EntityOption[] {
  const named = entityIds.map((entityId) => ({ entityId, name: friendlyName(entityId, states[entityId]) }));
  const counts = new Map<string, number>();
  named.forEach(({ name }) => counts.set(name, (counts.get(name) ?? 0) + 1));
  return named
    .map(({ entityId, name }) => ({
      value: entityId,
      label: (counts.get(name) ?? 0) > 1 && name !== entityId ? `${name} (${entityId})` : name,
    }))
    .sort((first, second) => first.label.localeCompare(second.label));
}

// The entities a card of this kind can show: the same kind the compact detail
// would open for them, so the tile and its detail keep working.
export function cardEntityOptions(widget: Widget, states: MockEntityStateMap): EntityOption[] {
  const ids = Object.keys(states).filter((entityId) => compactKindForEntity(entityId) === widget.kind);
  if (widget.entityId && !ids.includes(widget.entityId)) ids.push(widget.entityId);
  return toEntityOptions(states, ids);
}

export function batteryOptions(states: MockEntityStateMap): EntityOption[] {
  const ids = Object.entries(states)
    .filter(([entityId, entity]) => entityId.startsWith('sensor.') && stringAttribute(entity, 'device_class') === 'battery')
    .map(([entityId]) => entityId);
  return toEntityOptions(states, ids);
}

const POWER_CLASSES = new Set(['power', 'energy']);
const POWER_UNITS = new Set(['W', 'kW', 'Wh', 'kWh']);

// Sensors that say how much a plug or an appliance draws.
export function powerMeterOptions(states: MockEntityStateMap): EntityOption[] {
  const ids = Object.entries(states)
    .filter(([entityId, entity]) => {
      if (!entityId.startsWith('sensor.')) return false;
      const deviceClass = stringAttribute(entity, 'device_class');
      const unit = entity.unit ?? stringAttribute(entity, 'unit_of_measurement');
      return (deviceClass && POWER_CLASSES.has(deviceClass)) || (unit !== undefined && POWER_UNITS.has(unit));
    })
    .map(([entityId]) => entityId);
  return toEntityOptions(states, ids);
}

export function linkableOptions(widget: Widget, states: MockEntityStateMap): EntityOption[] {
  const taken = new Set([widget.entityId, ...linkedEntityIds(widget)]);
  const ids = Object.keys(states).filter((entityId) => isLinkableEntity(entityId) && !taken.has(entityId));
  return toEntityOptions(states, ids);
}

// The builder stored linked controls as small widgets with a type; the type
// is kept meaningful for layouts written before the compact Home.
function microTypeFor(entityId: string): MicroWidget['type'] {
  const domain = entityId.split('.')[0];
  if (domain === 'sensor') return 'value_pill';
  if (domain === 'binary_sensor') return 'status_glow';
  if (domain === 'number' || domain === 'input_number') return 'micro_slider';
  if (domain === 'button' || domain === 'input_button') return 'micro_button';
  if (domain === 'select' || domain === 'input_select') return 'value_pill';
  return 'micro_toggle';
}

export function withLinkedEntity(widget: Widget, entityId: string): Widget {
  if (!isLinkableEntity(entityId) || linkedEntityIds(widget).includes(entityId) || entityId === widget.entityId) return widget;
  const micro: MicroWidget = { id: `linked-${entityId}`, type: microTypeFor(entityId), entity: entityId };
  if (micro.type === 'micro_button') micro.buttonMode = 'push';
  return { ...widget, widgets: [...(widget.widgets ?? []), micro] };
}

export function withoutLinkedEntity(widget: Widget, entityId: string): Widget {
  const remaining = (widget.widgets ?? []).filter((micro) => micro.entity?.trim() !== entityId);
  return { ...widget, widgets: remaining.length > 0 ? remaining : undefined };
}
