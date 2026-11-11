// What a device's entities say about the device itself: battery level,
// connection, signal strength and the time of the last data received.

import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { toFiniteNumber } from '../../../utils/values';
import { deviceClass, normalize, resolveState, text, toTimestamp } from './deviceHealthEntityRead';

const CONNECTED_STATES = new Set(['on', 'online', 'connected', 'available', 'true']);
const DISCONNECTED_STATES = new Set([
  'off',
  'offline',
  'disconnected',
  'unavailable',
  'false',
]);

export function resolveBattery(
  entries: HaEntityRegistryEntry[],
  states: HaEntityStateMap,
) {
  const batteryEntity = entries
    .map((entry) => ({ entry, state: resolveState(states, entry.entityId) }))
    .find(({ entry, state }) => deviceClass(entry, state) === 'battery');
  const directBattery = batteryEntity
    ? toFiniteNumber(batteryEntity.state?.numericValue ?? batteryEntity.state?.state)
    : undefined;
  if (directBattery !== undefined) {
    return {
      level: Math.max(0, Math.min(100, Math.round(directBattery))),
      entityId: batteryEntity?.entry.entityId,
    };
  }

  for (const entry of entries) {
    const state = resolveState(states, entry.entityId);
    const attributes = state?.rawAttributes;
    const attributeValue =
      toFiniteNumber(attributes?.battery_level) ??
      toFiniteNumber(attributes?.battery_percentage) ??
      toFiniteNumber(attributes?.battery_percent) ??
      toFiniteNumber(attributes?.battery);
    if (attributeValue !== undefined) {
      return {
        level: Math.max(0, Math.min(100, Math.round(attributeValue))),
        entityId: entry.entityId,
      };
    }
  }
  return undefined;
}

export function resolveConnection(
  entries: HaEntityRegistryEntry[],
  states: HaEntityStateMap,
) {
  const candidate = entries
    .map((entry) => ({ entry, state: resolveState(states, entry.entityId) }))
    .find(({ entry, state }) => deviceClass(entry, state) === 'connectivity');
  if (!candidate?.state) return undefined;
  const state = normalize(candidate.state.state);
  if (CONNECTED_STATES.has(state)) {
    return { state: 'online' as const, entityId: candidate.entry.entityId };
  }
  if (DISCONNECTED_STATES.has(state)) {
    return { state: 'offline' as const, entityId: candidate.entry.entityId };
  }
  return undefined;
}

export function resolveSignal(
  entries: HaEntityRegistryEntry[],
  states: HaEntityStateMap,
) {
  const candidate = entries
    .map((entry) => ({ entry, state: resolveState(states, entry.entityId) }))
    .find(({ entry, state }) => deviceClass(entry, state) === 'signal strength');
  const value = toFiniteNumber(candidate?.state?.numericValue ?? candidate?.state?.state);
  return candidate && value !== undefined
    ? {
        value: Math.round(value),
        unit: candidate.state?.unit || text(candidate.state?.rawAttributes?.unit_of_measurement) || 'dBm',
        entityId: candidate.entry.entityId,
      }
    : undefined;
}


export function resolveLastDataUpdate(
  entries: HaEntityRegistryEntry[],
  states: HaEntityStateMap,
) {
  const timestamps = entries.flatMap((entry) => {
    const attributes = resolveState(states, entry.entityId)?.rawAttributes;
    const timestamp =
      toTimestamp(attributes?.__last_updated) ??
      toTimestamp(attributes?.last_updated) ??
      toTimestamp(attributes?.__last_changed) ??
      toTimestamp(attributes?.last_changed);
    return timestamp === undefined ? [] : [timestamp];
  });
  return timestamps.length > 0 ? Math.max(...timestamps) : undefined;
}
