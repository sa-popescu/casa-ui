// When a device last gave a sign of life, from its entities and from ZHA.

import type { HaEntityStateMap } from '../../../../types/ha';
import type { ZhaDevice } from '../houseHealthPayloads';
import { lastUpdatedOf } from './healthEntityRead';
import type { Lookups } from './healthLookups';

/** The latest sign of life of a device: any of its entities updated, or ZHA hearing from it. */
export function lastActivityOf(
  lookups: Lookups,
  states: HaEntityStateMap,
  deviceId: string | undefined,
  entityId: string,
  zhaLastSeen: ReadonlyMap<string, number>,
) {
  const entityIds = deviceId ? lookups.entityIdsByDevice.get(deviceId) ?? [entityId] : [entityId];
  let latest: number | undefined;
  for (const id of entityIds) {
    const updated = lastUpdatedOf(states[id]);
    if (updated !== undefined && (latest === undefined || updated > latest)) latest = updated;
  }
  const seen = deviceId ? zhaLastSeen.get(deviceId) : undefined;
  if (seen !== undefined && (latest === undefined || seen > latest)) latest = seen;
  return latest;
}

export function zhaLastSeenByDevice(devices: ZhaDevice[] | null | undefined) {
  const map = new Map<string, number>();
  for (const device of devices ?? []) {
    if (device.deviceId && device.lastSeenMs !== undefined) map.set(device.deviceId, device.lastSeenMs);
  }
  return map;
}
