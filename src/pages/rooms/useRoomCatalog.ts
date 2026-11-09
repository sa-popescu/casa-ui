// Every room and floor the Rooms page knows: Home Assistant's areas and floors
// with the edits made in this session laid over them until the registries
// report them, and the rooms this browser made before rooms required Home
// Assistant.
import React from 'react';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaFloorEntry } from './haRegistryModel';
import { readStoredCustomRooms, writeStoredCustomRooms } from './roomsStorage';
import type { CustomRoomRecord, RoomTab } from './roomsTypes';
import { applyLocalRegistryEdits, countRoomsByFloor } from './roomTabsModel';

export function useRoomCatalog({
  haConnected,
  haAreas,
  haFloors,
  canManageRooms,
}: {
  haConnected: boolean;
  haAreas: HaArea[];
  haFloors: HaFloorEntry[];
  canManageRooms: boolean;
}) {
  const [customRooms, setCustomRooms] = React.useState<CustomRoomRecord[]>(readStoredCustomRooms);
  const [createdHaAreas, setCreatedHaAreas] = React.useState<HaArea[]>([]);
  const [deletedHaAreaIds, setDeletedHaAreaIds] = React.useState<string[]>([]);
  const [createdHaFloors, setCreatedHaFloors] = React.useState<HaFloorEntry[]>([]);
  const [deletedHaFloorIds, setDeletedHaFloorIds] = React.useState<string[]>([]);

  const effectiveHaAreas = React.useMemo<HaArea[]>(() => {
    if (!haConnected) {
      return [];
    }
    return applyLocalRegistryEdits(haAreas, createdHaAreas, deletedHaAreaIds, (area) => area.area_id);
  }, [createdHaAreas, deletedHaAreaIds, haAreas, haConnected]);

  const effectiveHaFloors = React.useMemo<HaFloorEntry[]>(() => {
    if (!haConnected) {
      return [];
    }
    return applyLocalRegistryEdits(haFloors, createdHaFloors, deletedHaFloorIds, (floor) => floor.floor_id);
  }, [createdHaFloors, deletedHaFloorIds, haConnected, haFloors]);

  const floorById = React.useMemo(
    () => new Map(effectiveHaFloors.map((floor) => [floor.floor_id, floor])),
    [effectiveHaFloors],
  );
  const areaById = React.useMemo(
    () => new Map(effectiveHaAreas.map((area) => [area.area_id, area])),
    [effectiveHaAreas],
  );
  const roomCountByFloorId = React.useMemo<Record<string, number>>(
    () => countRoomsByFloor(effectiveHaAreas),
    [effectiveHaAreas],
  );

  const haRoomTabs = React.useMemo<RoomTab[]>(
    () =>
      effectiveHaAreas.map((area) => ({
        id: area.area_id,
        name: area.name,
        source: 'ha',
      })),
    [effectiveHaAreas],
  );

  const customRoomTabs = React.useMemo<RoomTab[]>(
    () =>
      [...customRooms]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((room) => ({
          id: room.id,
          name: room.name,
          source: 'custom',
        })),
    [customRooms],
  );

  const allRoomTabs = React.useMemo<RoomTab[]>(() => {
    return [...haRoomTabs, ...customRoomTabs];
  }, [customRoomTabs, haRoomTabs]);

  React.useEffect(() => {
    if (!canManageRooms || typeof window === 'undefined') {
      return;
    }
    writeStoredCustomRooms(customRooms);
  }, [canManageRooms, customRooms]);

  return {
    setCustomRooms,
    setCreatedHaAreas,
    setDeletedHaAreaIds,
    setCreatedHaFloors,
    setDeletedHaFloorIds,
    effectiveHaAreas,
    effectiveHaFloors,
    floorById,
    areaById,
    roomCountByFloorId,
    allRoomTabs,
  };
}

export type RoomCatalog = ReturnType<typeof useRoomCatalog>;
