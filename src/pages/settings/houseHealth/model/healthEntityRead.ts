// Small readers over entities and registry rows that the sections share:
// names, rooms, times, numbers, and which rows the owner chose not to see.

import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../../services/haRegistryPresentation';
import type { HaEntityState } from '../../../../types/ha';
import type { Lookups } from './healthLookups';

export function normalize(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
}

export function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function domainOf(entityId: string) {
  return entityId.slice(0, Math.max(0, entityId.indexOf('.'))) || 'other';
}

export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timestamp(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function lastChangedOf(entity: HaEntityState | undefined) {
  return timestamp(entity?.rawAttributes?.__last_changed) ?? timestamp(entity?.rawAttributes?.last_changed);
}

export function lastUpdatedOf(entity: HaEntityState | undefined) {
  return timestamp(entity?.rawAttributes?.__last_updated) ?? lastChangedOf(entity);
}

function fallbackName(entityId: string) {
  const objectId = entityId.slice(entityId.indexOf('.') + 1);
  return objectId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function entityName(entityId: string, entity: HaEntityState | undefined, entry: HaEntityRegistryEntry | undefined) {
  return (
    text(entity?.rawAttributes?.friendly_name) ||
    text(entry?.name) ||
    text(entry?.originalName) ||
    fallbackName(entityId)
  );
}

export function deviceName(device: HaDeviceRegistryEntry | undefined) {
  return text(device?.nameByUser) || text(device?.name) || undefined;
}

export function areaNameFor(lookups: Lookups, entry: HaEntityRegistryEntry | undefined, device: HaDeviceRegistryEntry | undefined) {
  const areaId = entry?.areaId ?? device?.areaId;
  return areaId ? lookups.areaNameById.get(areaId) ?? undefined : undefined;
}

// Hidden and disabled rows are the owner's "I do not want to see this".
export function isShown(entry: HaEntityRegistryEntry | undefined, device: HaDeviceRegistryEntry | undefined) {
  return !entry?.disabledBy && !entry?.hiddenBy && !device?.disabledBy;
}

export function isSupportEntity(entry: HaEntityRegistryEntry | undefined) {
  const category = normalize(entry?.entityCategory);
  return category === 'diagnostic' || category === 'config';
}
