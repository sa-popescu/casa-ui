// What the Rooms page keeps in this browser: the rooms made here before rooms
// required Home Assistant, the room shown last, and the offline copy of the
// devices hidden in each room. Reading never throws; a damaged value reads as
// nothing stored.
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from '../../services/safeStorage';
import { normalizeRoomName, uniqueStrings } from './roomTextModel';
import type { CustomRoomRecord, HiddenRoomEntitiesByRoom } from './roomsTypes';

const CUSTOM_ROOMS_STORAGE_KEY = 'ha.dashboard.rooms.customRooms.v1';
const ACTIVE_ROOM_STORAGE_KEY = 'ha.dashboard.rooms.activeRoomId.v1';
const ROOM_ENTITY_VISIBILITY_STORAGE_KEY = 'ha.dashboard.rooms.hiddenEntitiesByRoom.v1';

const ROOM_ID_CUSTOM_PREFIX = 'custom:';

export function parseCustomRooms(raw: string | null): CustomRoomRecord[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') {
          return null;
        }
        const id =
          typeof (entry as { id?: unknown }).id === 'string'
            ? (entry as { id: string }).id.trim()
            : '';
        const name =
          typeof (entry as { name?: unknown }).name === 'string'
            ? normalizeRoomName((entry as { name: string }).name)
            : '';
        const createdAtRaw = (entry as { createdAt?: unknown }).createdAt;
        const createdAt =
          typeof createdAtRaw === 'number' && Number.isFinite(createdAtRaw)
            ? createdAtRaw
            : Date.now();
        if (!id || !name) {
          return null;
        }
        return {
          id: id.startsWith(ROOM_ID_CUSTOM_PREFIX) ? id : `${ROOM_ID_CUSTOM_PREFIX}${id}`,
          name,
          createdAt,
        } satisfies CustomRoomRecord;
      })
      .filter((entry): entry is CustomRoomRecord => entry !== null);
  } catch {
    return [];
  }
}

export function readStoredCustomRooms() {
  return parseCustomRooms(safeGetItem(getSafeStorage(), CUSTOM_ROOMS_STORAGE_KEY));
}

export function writeStoredCustomRooms(customRooms: CustomRoomRecord[]) {
  safeSetItem(getSafeStorage(), CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(customRooms));
}

export function readStoredActiveRoomId() {
  const raw = safeGetItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY);
  return typeof raw === 'string' ? raw.trim() : '';
}

// No room to remember clears the stored one.
export function writeStoredActiveRoomId(activeRoomId: string) {
  if (!activeRoomId) {
    safeRemoveItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY);
    return;
  }
  safeSetItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY, activeRoomId);
}

export function parseHiddenRoomEntitiesByRoom(raw: string | null): HiddenRoomEntitiesByRoom {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.entries(parsed as Record<string, unknown>).reduce<HiddenRoomEntitiesByRoom>((acc, [roomId, value]) => {
      const normalizedRoomId = roomId.trim();
      if (!normalizedRoomId || !Array.isArray(value)) {
        return acc;
      }
      const entityIds = uniqueStrings(value.filter((entry): entry is string => typeof entry === 'string'));
      if (entityIds.length > 0) {
        acc[normalizedRoomId] = entityIds;
      }
      return acc;
    }, {});
  } catch {
    return {};
  }
}

export function readStoredHiddenRoomEntitiesByRoom() {
  return parseHiddenRoomEntitiesByRoom(
    safeGetItem(getSafeStorage(), ROOM_ENTITY_VISIBILITY_STORAGE_KEY),
  );
}

// The browser copy mirrors the house configuration, so this device still hides
// the right devices while Home Assistant is out of reach.
export function writeStoredHiddenRoomEntitiesByRoom(value: HiddenRoomEntitiesByRoom) {
  safeSetItem(getSafeStorage(), ROOM_ENTITY_VISIBILITY_STORAGE_KEY, JSON.stringify(value));
}
