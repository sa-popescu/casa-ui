// The organizer's drafts of floors, rooms and entities, as plain functions:
// read from Home Assistant's registry answers (the full lists, or the compact
// ones made for display with their short field names), compared with what
// was read to find what changed, checked before saving, and turned into the
// registry messages that save them. No React and no requests, so the rules
// can be tested on plain answers.
import { isRecord } from '../../../utils/values';

export type FloorDraft = {
  key: string;
  floorId?: string;
  name: string;
  level: string;
  originalName: string;
  originalLevel: number | null;
  isNew: boolean;
};

export type RoomDraft = {
  key: string;
  areaId?: string;
  name: string;
  floorKey: string;
  originalName: string;
  originalFloorId: string;
  isNew: boolean;
};

export type EntityDraft = {
  entityId: string;
  name: string;
  areaKey: string;
  originalName: string;
  originalAreaId: string;
  deviceId?: string;
};

export type OrganizerStep = 'floors' | 'rooms' | 'entities' | 'review';

export const ORGANIZER_STEPS: OrganizerStep[] = ['floors', 'rooms', 'entities', 'review'];

function stringValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function registryList(payload: unknown, key: 'entities' | 'devices') {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  return Array.isArray(payload[key]) ? payload[key] : [];
}

export function parseFloors(payload: unknown): FloorDraft[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap<FloorDraft>((entry) => {
    if (!isRecord(entry)) return [];
    const floorId = stringValue(entry.floor_id);
    const name = stringValue(entry.name);
    if (!floorId || !name) return [];
    const level = typeof entry.level === 'number' && Number.isFinite(entry.level) ? entry.level : null;
    return [{
      key: floorId,
      floorId,
      name,
      level: level === null ? '' : String(level),
      originalName: name,
      originalLevel: level,
      isNew: false,
    }];
  });
}

export function parseRooms(payload: unknown): RoomDraft[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap<RoomDraft>((entry) => {
    if (!isRecord(entry)) return [];
    const areaId = stringValue(entry.area_id);
    const name = stringValue(entry.name);
    if (!areaId || !name) return [];
    const floorId = stringValue(entry.floor_id);
    return [{
      key: areaId,
      areaId,
      name,
      floorKey: floorId,
      originalName: name,
      originalFloorId: floorId,
      isNew: false,
    }];
  });
}

export function parseDeviceAreas(payload: unknown) {
  const areas = new Map<string, string>();
  registryList(payload, 'devices').forEach((entry) => {
    if (!isRecord(entry)) return;
    const deviceId = stringValue(entry.id) || stringValue(entry.device_id) || stringValue(entry.di);
    const areaId = stringValue(entry.area_id) || stringValue(entry.ai);
    if (deviceId && areaId) areas.set(deviceId, areaId);
  });
  return areas;
}

function fallbackEntityName(entityId: string) {
  const objectId = entityId.split('.')[1] ?? entityId;
  return objectId
    .split('_')
    .filter(Boolean)
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(' ');
}

export function parseEntities(payload: unknown, deviceAreas: Map<string, string>): EntityDraft[] {
  return registryList(payload, 'entities').flatMap<EntityDraft>((entry) => {
    if (!isRecord(entry)) return [];
    const entityId = stringValue(entry.entity_id) || stringValue(entry.ei);
    if (!entityId) return [];
    const deviceId = stringValue(entry.device_id) || stringValue(entry.di);
    const directAreaId = stringValue(entry.area_id) || stringValue(entry.ai);
    const areaId = directAreaId || (deviceId ? deviceAreas.get(deviceId) ?? '' : '');
    const name =
      stringValue(entry.name) ||
      stringValue(entry.original_name) ||
      stringValue(entry.en) ||
      fallbackEntityName(entityId);
    return [{
      entityId,
      name,
      areaKey: areaId,
      originalName: name,
      originalAreaId: areaId,
      deviceId: deviceId || undefined,
    }];
  });
}

export function parseCreatedId(payload: unknown, key: 'floor_id' | 'area_id') {
  return isRecord(payload) ? stringValue(payload[key]) : '';
}

/** A floor's level as typed: null when empty, undefined when it is not a whole number. */
export function parseLevel(value: string) {
  if (!value.trim()) return null;
  const numeric = Number(value);
  return Number.isInteger(numeric) ? numeric : undefined;
}

export function changedFloor(floor: FloorDraft) {
  return floor.isNew || floor.name.trim() !== floor.originalName || parseLevel(floor.level) !== floor.originalLevel;
}

export function changedRoom(room: RoomDraft) {
  return room.isNew || room.name.trim() !== room.originalName || room.floorKey !== room.originalFloorId;
}

export function changedEntity(entity: EntityDraft) {
  return entity.name.trim() !== entity.originalName || entity.areaKey !== entity.originalAreaId;
}

/** The drafts that differ from what was read, which the review tab counts and the save sends. */
export function collectOrganizerChanges(floors: FloorDraft[], rooms: RoomDraft[], entities: EntityDraft[]) {
  const changedFloors = floors.filter(changedFloor);
  const changedRooms = rooms.filter(changedRoom);
  const changedEntities = entities.filter(changedEntity);
  const totalChanges = changedFloors.length + changedRooms.length + changedEntities.length;
  return { changedFloors, changedRooms, changedEntities, totalChanges };
}

export type OrganizerChanges = ReturnType<typeof collectOrganizerChanges>;

/** The entities whose name or entity id holds the search, ignoring case; all of them for an empty search. */
export function filterEntityDrafts(entities: EntityDraft[], search: string) {
  const query = search.trim().toLowerCase();
  if (!query) return entities;
  return entities.filter((entity) => `${entity.name} ${entity.entityId}`.toLowerCase().includes(query));
}

/**
 * The tab whose drafts cannot be saved, if any: a floor needs a name and a
 * whole-number level (or none), a room needs a name.
 */
export function findInvalidDraftStep(floors: FloorDraft[], rooms: RoomDraft[]): 'floors' | 'rooms' | null {
  if (floors.some((floor) => !floor.name.trim() || parseLevel(floor.level) === undefined)) return 'floors';
  if (rooms.some((room) => !room.name.trim())) return 'rooms';
  return null;
}

export function floorRegistryMessage(floor: FloorDraft) {
  const level = parseLevel(floor.level);
  return floor.isNew
    ? {
        type: 'config/floor_registry/create',
        name: floor.name.trim(),
        ...(level === null ? {} : { level }),
      }
    : { type: 'config/floor_registry/update', floor_id: floor.floorId, name: floor.name.trim(), level };
}

/** `floorIdByKey` holds the floors read and those the save has just created. */
export function roomRegistryMessage(room: RoomDraft, floorIdByKey: Map<string, string>) {
  const floorId = room.floorKey ? floorIdByKey.get(room.floorKey) ?? null : null;
  return room.isNew
    ? {
        type: 'config/area_registry/create',
        name: room.name.trim(),
        ...(floorId ? { floor_id: floorId } : {}),
      }
    : { type: 'config/area_registry/update', area_id: room.areaId, name: room.name.trim(), floor_id: floorId };
}

/** `areaIdByKey` holds the rooms read and those the save has just created. */
export function entityRegistryMessage(entity: EntityDraft, areaIdByKey: Map<string, string>) {
  const areaId = entity.areaKey ? areaIdByKey.get(entity.areaKey) ?? entity.areaKey : null;
  return {
    type: 'config/entity_registry/update',
    entity_id: entity.entityId,
    name: entity.name.trim() || null,
    area_id: areaId,
  };
}
