// Which of a room's devices are drawn as panels under its header (see
// RoomDevicePanels) instead of tiles: its appliances with their controls in
// place, the devices known by their buttons, and the sensors that say how
// warm and how humid the room is.
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { MAINTENANCE_BUTTON_CLASSES } from '../../compact/detail/relatedEntities';
import { roomPanelKind, type RoomAmbientSensors } from '../../compact/rooms/RoomDevicePanels';
import { selectRoomActionAppliances, type RoomRegistryEntity } from '../../compact/rooms/roomTileModel';
import type { HaEntityStateMap } from '../../types/ha';
import type { RoomEntityBuckets } from './roomsTypes';
import { uniqueStrings } from './roomTextModel';

type RegistryByEntityId = Map<string, RoomRegistryEntity>;

// Comfort devices, covers and the other devices a panel can draw, without
// the ones that describe the installation.
export function selectRoomPanelEntityIds(buckets: RoomEntityBuckets, registryByEntityId: RegistryByEntityId) {
  return uniqueStrings([
    ...buckets.climates,
    ...buckets.fans,
    ...buckets.covers,
    ...buckets.others,
  ]).filter(
    (entityId) => roomPanelKind(entityId) !== undefined && !registryByEntityId.get(entityId)?.entityCategory,
  );
}

// Devices known by their buttons (a litter box, a feeder) are one panel of
// actions instead of a tile per button.
export function selectRoomAppliances(
  buckets: RoomEntityBuckets,
  registryByEntityId: RegistryByEntityId,
  haStates: HaEntityStateMap,
) {
  return selectRoomActionAppliances(
    uniqueStrings(Object.values(buckets).flat()),
    registryByEntityId,
    (entityId) =>
      MAINTENANCE_BUTTON_CLASSES.has(`${haStates[entityId]?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase()),
  );
}

export function pickRoomAmbientSensors({
  sensorEntityIds,
  panelEntityIds,
  registryByEntityId,
  haStates,
  area,
}: {
  sensorEntityIds: string[];
  panelEntityIds: string[];
  registryByEntityId: RegistryByEntityId;
  haStates: HaEntityStateMap;
  area: HaArea | null;
}): RoomAmbientSensors {
  const applianceDeviceIds = new Set(
    panelEntityIds.map((entityId) => registryByEntityId.get(entityId)?.deviceId).filter(Boolean),
  );
  const pick = (kind: 'temperature' | 'humidity', configured: string | null | undefined) => {
    // The sensor Home Assistant's area names, when it has one.
    if (configured && haStates[configured]) return configured;
    const candidates = sensorEntityIds.filter(
      (entityId) =>
        entityId.startsWith('sensor.') &&
        `${haStates[entityId]?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase() === kind &&
        !registryByEntityId.get(entityId)?.entityCategory,
    );
    // A room sensor before an appliance's own probe (a humidifier measures
    // the air at its outlet, not the room's).
    return (
      candidates.find((entityId) => !applianceDeviceIds.has(registryByEntityId.get(entityId)?.deviceId)) ??
      candidates[0]
    );
  };
  return {
    temperature: pick('temperature', area?.temperature_entity_id),
    humidity: pick('humidity', area?.humidity_entity_id),
  };
}
