// Which rooms the Rooms page lists: Home Assistant's areas and floors with the
// edits this session made to them, and the rooms a floor, or a property's
// "all floors", shows.
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { RoomTab } from './roomsTypes';

/**
 * Home Assistant's list with this session's edits on top: an entry created or
 * saved here replaces the registry's copy (or joins the list when the registry
 * has not reported it yet), and a deleted one is left out.
 */
export function applyLocalRegistryEdits<T>(
  registryEntries: T[],
  createdEntries: T[],
  deletedIds: string[],
  idOf: (entry: T) => string,
): T[] {
  const deleted = new Set(deletedIds);
  const localById = new Map(createdEntries.map((entry) => [idOf(entry), entry]));
  const visibleEntries = registryEntries.filter((entry) => !deleted.has(idOf(entry)));
  const knownIds = new Set(visibleEntries.map((entry) => idOf(entry)));
  return [
    ...visibleEntries.map((entry) => localById.get(idOf(entry)) ?? entry),
    ...createdEntries.filter((entry) => !knownIds.has(idOf(entry)) && !deleted.has(idOf(entry))),
  ];
}

export function countRoomsByFloor(areas: HaArea[]): Record<string, number> {
  return areas.reduce<Record<string, number>>((acc, area) => {
    if (area.floor_id) {
      acc[area.floor_id] = (acc[area.floor_id] ?? 0) + 1;
    }
    return acc;
  }, {});
}

export function selectRoomTabsForFloor({
  allRoomTabs,
  areas,
  selectedFloorId,
  hasMultipleProperties,
  propertyFloorIds,
}: {
  allRoomTabs: RoomTab[];
  areas: HaArea[];
  selectedFloorId: string;
  hasMultipleProperties: boolean;
  propertyFloorIds: Set<string>;
}): RoomTab[] {
  if (selectedFloorId === 'all') {
    if (!hasMultipleProperties) {
      return allRoomTabs;
    }
    // "All floors" means every floor of THIS property, never both addresses.
    // Two kinds of room are deliberately kept: an area with no floor at all
    // belongs to no property and would otherwise become unreachable, and a
    // browser-local custom room was never floor-bound to begin with.
    return allRoomTabs.filter((tab) => {
      if (tab.source !== 'ha') {
        return true;
      }
      const area = areas.find((haArea) => haArea.area_id === tab.id);
      if (!area?.floor_id) {
        return true;
      }
      return propertyFloorIds.has(area.floor_id);
    });
  }
  return allRoomTabs.filter((tab) => {
    if (tab.source !== 'ha') {
      return false;
    }
    const area = areas.find((haArea) => haArea.area_id === tab.id);
    return area?.floor_id === selectedFloorId;
  });
}

// The rooms "all floors" shows: every room with one property, this
// property's rooms (and the floorless ones) with several.
export function countAllFloorsRooms({
  allRoomTabs,
  areaById,
  hasMultipleProperties,
  propertyFloorIds,
}: {
  allRoomTabs: RoomTab[];
  areaById: Map<string, HaArea>;
  hasMultipleProperties: boolean;
  propertyFloorIds: Set<string>;
}) {
  return hasMultipleProperties
    ? allRoomTabs.filter((tab) => {
        if (tab.source !== 'ha') return true;
        const floorId = areaById.get(tab.id)?.floor_id;
        return !floorId || propertyFloorIds.has(floorId);
      }).length
    : allRoomTabs.length;
}
