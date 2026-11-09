// The room's appliances, drawn with their controls in place where the board
// provides them (see RoomDevicePanels), and the sensors that say how the
// room is. A page drawn on its own keeps every device as a tile.
import React from 'react';
import { useDeviceDetailEnvironment } from '../../compact/detail/DeviceDetailContext';
import { roomPanelColumns, type RoomAmbientSensors } from '../../compact/rooms/RoomDevicePanels';
import type { RoomRegistryEntity } from '../../compact/rooms/roomTileModel';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaEntityStateMap } from '../../types/ha';
import { pickRoomAmbientSensors, selectRoomAppliances, selectRoomPanelEntityIds } from './roomPanelsModel';
import type { RoomEntityBuckets } from './roomsTypes';

export function useRoomPanels({
  visibleActiveBuckets,
  roomRegistryByEntityId,
  haStates,
  activeRoomArea,
}: {
  visibleActiveBuckets: RoomEntityBuckets;
  roomRegistryByEntityId: Map<string, RoomRegistryEntity>;
  haStates: HaEntityStateMap;
  activeRoomArea: HaArea | null;
}) {
  const deviceDetailEnvironment = useDeviceDetailEnvironment();
  const hasDeviceDetailEnvironment = deviceDetailEnvironment !== null;
  const roomPanelEntityIds = React.useMemo(
    () =>
      hasDeviceDetailEnvironment
        ? selectRoomPanelEntityIds(visibleActiveBuckets, roomRegistryByEntityId)
        : [],
    [hasDeviceDetailEnvironment, roomRegistryByEntityId, visibleActiveBuckets],
  );
  const roomActionAppliances = React.useMemo(
    () =>
      hasDeviceDetailEnvironment
        ? selectRoomAppliances(visibleActiveBuckets, roomRegistryByEntityId, haStates)
        : [],
    [haStates, hasDeviceDetailEnvironment, roomRegistryByEntityId, visibleActiveBuckets],
  );
  const roomPanelEntityIdSet = React.useMemo(
    () => new Set([...roomPanelEntityIds, ...roomActionAppliances.flatMap((appliance) => appliance.buttonIds)]),
    [roomActionAppliances, roomPanelEntityIds],
  );
  const roomPanelDeviceCount = roomPanelEntityIds.length + roomActionAppliances.length;
  const roomAmbientSensors = React.useMemo<RoomAmbientSensors>(() => {
    if (!hasDeviceDetailEnvironment) return {};
    return pickRoomAmbientSensors({
      sensorEntityIds: visibleActiveBuckets.sensors,
      panelEntityIds: roomPanelEntityIds,
      registryByEntityId: roomRegistryByEntityId,
      haStates,
      area: activeRoomArea,
    });
  }, [activeRoomArea, haStates, hasDeviceDetailEnvironment, roomPanelEntityIds, roomRegistryByEntityId, visibleActiveBuckets]);
  const hasRoomPanels =
    roomPanelDeviceCount > 0 || Boolean(roomAmbientSensors.temperature || roomAmbientSensors.humidity);
  // Panels that fill one column only (one appliance, or just the readings)
  // take the first column of the page instead of a row across it, where a
  // lone panel would be stretched thin.
  const roomPanelsInColumn =
    hasRoomPanels &&
    roomPanelColumns(
      Number(Boolean(roomAmbientSensors.temperature)) + Number(Boolean(roomAmbientSensors.humidity)),
      roomPanelDeviceCount,
    ) === 1;

  return {
    roomPanelEntityIds,
    roomActionAppliances,
    roomPanelEntityIdSet,
    roomAmbientSensors,
    hasRoomPanels,
    roomPanelsInColumn,
  };
}

export type RoomPanels = ReturnType<typeof useRoomPanels>;
