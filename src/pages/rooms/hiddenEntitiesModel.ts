// Changes to the devices hidden in each room. A room whose last hidden device
// comes back is removed from the map rather than kept with an empty list.
import type { HiddenRoomEntitiesByRoom } from './roomsTypes';
import { uniqueStrings } from './roomTextModel';

function withRoomHiddenIds(current: HiddenRoomEntitiesByRoom, roomId: string, nextHiddenIds: string[]) {
  const next = { ...current };
  if (nextHiddenIds.length > 0) {
    next[roomId] = nextHiddenIds;
  } else {
    delete next[roomId];
  }
  return next;
}

// Hides a shown device, or shows a hidden one.
export function toggleHiddenEntity(
  current: HiddenRoomEntitiesByRoom,
  roomId: string,
  entityId: string,
): HiddenRoomEntitiesByRoom {
  const currentHiddenIds = current[roomId] ?? [];
  const isHidden = currentHiddenIds.includes(entityId);
  const nextHiddenIds = isHidden
    ? currentHiddenIds.filter((hiddenEntityId) => hiddenEntityId !== entityId)
    : uniqueStrings([...currentHiddenIds, entityId]);
  return withRoomHiddenIds(current, roomId, nextHiddenIds);
}

// Devices moved into a room are shown there. The map is returned unchanged
// when none of them was hidden.
export function showMovedEntities(
  current: HiddenRoomEntitiesByRoom,
  roomId: string,
  movedEntityIds: Set<string>,
): HiddenRoomEntitiesByRoom {
  const currentHiddenIds = current[roomId] ?? [];
  const nextHiddenIds = currentHiddenIds.filter((entityId) => !movedEntityIds.has(entityId));
  if (nextHiddenIds.length === currentHiddenIds.length) {
    return current;
  }
  return withRoomHiddenIds(current, roomId, nextHiddenIds);
}
