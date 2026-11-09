// The floor and the room the Rooms page shows. The room is remembered in this
// browser, a room opened from Home wins over it, and a selection that no
// longer exists (a deleted room, a floor of another property) falls back to
// the first room or to all floors.
import React from 'react';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import { readStoredActiveRoomId, writeStoredActiveRoomId } from './roomsStorage';
import type { RoomTab } from './roomsTypes';
import { selectRoomTabsForFloor } from './roomTabsModel';
import type { RoomCatalog } from './useRoomCatalog';
import type { RoomPropertyScope } from './useRoomPropertyScope';

export function useRoomSelection({
  catalog,
  scope,
  requestedRoomId,
  rt,
}: {
  catalog: RoomCatalog;
  scope: RoomPropertyScope;
  requestedRoomId: string | null;
  rt: RoomsTranslator;
}) {
  const { allRoomTabs, effectiveHaAreas, floorById, areaById } = catalog;
  const { hasMultipleProperties, propertyFloorIds } = scope;
  const [activeRoomId, setActiveRoomId] = React.useState<string>(readStoredActiveRoomId);
  const [selectedFloorId, setSelectedFloorId] = React.useState<string>('all');

  const currentFloor = selectedFloorId === 'all' ? undefined : floorById.get(selectedFloorId);
  const currentFloorLabel = selectedFloorId === 'all' ? rt('allFloors') : currentFloor?.name ?? rt('allFloors');

  const roomTabs = React.useMemo<RoomTab[]>(
    () =>
      selectRoomTabsForFloor({
        allRoomTabs,
        areas: effectiveHaAreas,
        selectedFloorId,
        hasMultipleProperties,
        propertyFloorIds,
      }),
    [allRoomTabs, effectiveHaAreas, hasMultipleProperties, propertyFloorIds, selectedFloorId],
  );

  const roomIds = React.useMemo(() => new Set(roomTabs.map((tab) => tab.id)), [roomTabs]);
  const activeRoomTab = React.useMemo(
    () => roomTabs.find((tab) => tab.id === activeRoomId) ?? roomTabs[0] ?? null,
    [activeRoomId, roomTabs],
  );
  const activeRoomTitle = activeRoomTab?.name ?? (selectedFloorId === 'all' ? rt('rooms') : currentFloorLabel);
  const activeRoomTitleKey = `${activeRoomTab?.id ?? 'default-room'}:${activeRoomTitle}`;
  const activeRoomArea = React.useMemo(
    () => (activeRoomTab?.source === 'ha' ? areaById.get(activeRoomTab.id) ?? null : null),
    [activeRoomTab, areaById],
  );
  const activeRoomAreaId = activeRoomTab?.source === 'ha' ? activeRoomTab.id : null;

  // This fallback runs before the effect that follows: when both set the room
  // in one pass, the room requested from Home is the one that stays.
  React.useEffect(() => {
    const firstRoomTab = roomTabs[0];
    if (!firstRoomTab) {
      if (activeRoomId) {
        setActiveRoomId('');
      }
      return;
    }
    if (!activeRoomId || !roomIds.has(activeRoomId)) {
      setActiveRoomId(firstRoomTab.id);
    }
  }, [activeRoomId, roomIds, roomTabs]);

  React.useEffect(() => {
    if (!requestedRoomId) return;
    setSelectedFloorId('all');
    setActiveRoomId(requestedRoomId);
  }, [requestedRoomId]);

  React.useEffect(() => {
    if (selectedFloorId === 'all') {
      return;
    }
    // A floor that was deleted, or that belongs to the property the user just
    // switched away from, cannot stay selected.
    if (floorById.has(selectedFloorId) && propertyFloorIds.has(selectedFloorId)) {
      return;
    }
    setSelectedFloorId('all');
  }, [floorById, propertyFloorIds, selectedFloorId]);

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    writeStoredActiveRoomId(activeRoomId);
  }, [activeRoomId]);

  return {
    activeRoomId,
    setActiveRoomId,
    selectedFloorId,
    setSelectedFloorId,
    currentFloor,
    currentFloorLabel,
    roomTabs,
    activeRoomTab,
    activeRoomTitle,
    activeRoomTitleKey,
    activeRoomArea,
    activeRoomAreaId,
  };
}

export type RoomSelection = ReturnType<typeof useRoomSelection>;
