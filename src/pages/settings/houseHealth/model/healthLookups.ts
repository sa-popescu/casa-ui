// The registries indexed once per report, so every section looks entities,
// devices and rooms up the same way.

import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../../services/haRegistryPresentation';
import type { HouseHealthInput } from './healthTypes';

export type Lookups = {
  registryByEntity: Map<string, HaEntityRegistryEntry>;
  deviceById: Map<string, HaDeviceRegistryEntry>;
  areaNameById: Map<string, string>;
  entityIdsByDevice: Map<string, string[]>;
};

// Built once per call. The registries hold a few thousand rows at most.
export function buildLookups(input: HouseHealthInput): Lookups {
  const registryByEntity = new Map<string, HaEntityRegistryEntry>();
  const entityIdsByDevice = new Map<string, string[]>();
  for (const entry of input.entityRegistry ?? []) {
    registryByEntity.set(entry.entityId, entry);
    if (entry.deviceId) {
      const list = entityIdsByDevice.get(entry.deviceId) ?? [];
      list.push(entry.entityId);
      entityIdsByDevice.set(entry.deviceId, list);
    }
  }
  return {
    registryByEntity,
    deviceById: new Map((input.deviceRegistry ?? []).map((device) => [device.id, device])),
    areaNameById: new Map((input.areas ?? []).map((area) => [area.area_id, area.name])),
    entityIdsByDevice,
  };
}
