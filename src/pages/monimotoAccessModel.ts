import type { HaEntityStateMap } from '../types/ha';
import type { HaEntityRegistryEntry } from '../services/haRegistryPresentation';

export type MonimotoLocationFreshness = 'recent' | 'stale' | 'unknown';

export type MonimotoAccessTracker = {
  entityId: string;
  name: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  locationUpdatedAt: number | null;
  batteryPercent: number | null;
};

export const MONIMOTO_LOCATION_STALE_AFTER_MS = 15 * 60 * 1000;

function toFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizedEntityLabel(entry: HaEntityRegistryEntry) {
  return `${entry.entityId} ${entry.name ?? ''} ${entry.originalName ?? ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function relatedEntity(
  entries: HaEntityRegistryEntry[],
  deviceId: string | undefined,
  key: 'lastknownlocationupdated' | 'batterypercentage',
) {
  if (!deviceId) return undefined;
  return entries.find(
    (entry) =>
      entry.platform === 'monimoto' &&
      entry.deviceId === deviceId &&
      normalizedEntityLabel(entry).includes(key),
  );
}

function timestampFromState(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim() || value === 'unknown' || value === 'unavailable') {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function resolveMonimotoAccessTrackers(
  states: HaEntityStateMap,
  registry: HaEntityRegistryEntry[],
): MonimotoAccessTracker[] {
  return registry
    .filter((entry) => entry.platform === 'monimoto' && entry.entityId.startsWith('device_tracker.'))
    .map((entry) => {
      const state = states[entry.entityId];
      const attributes = state?.rawAttributes ?? {};
      const updatedEntity = relatedEntity(registry, entry.deviceId, 'lastknownlocationupdated');
      const batteryEntity = relatedEntity(registry, entry.deviceId, 'batterypercentage');

      return {
        entityId: entry.entityId,
        name: entry.name || entry.originalName || entry.entityId,
        state: state?.state ?? 'unavailable',
        latitude: toFiniteNumber(attributes.latitude),
        longitude: toFiniteNumber(attributes.longitude),
        locationUpdatedAt: timestampFromState(updatedEntity ? states[updatedEntity.entityId]?.state : null),
        batteryPercent: toFiniteNumber(batteryEntity ? states[batteryEntity.entityId]?.state : null),
      };
    });
}

export function monimotoLocationFreshness(
  updatedAt: number | null,
  now = Date.now(),
): MonimotoLocationFreshness {
  if (updatedAt === null || !Number.isFinite(updatedAt)) return 'unknown';
  return now - updatedAt <= MONIMOTO_LOCATION_STALE_AFTER_MS ? 'recent' : 'stale';
}