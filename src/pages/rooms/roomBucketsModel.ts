// Sorts a room's entities into buckets by domain, and says which buckets each
// section of the page draws. Sections are named by id: clima, lights,
// switches, media, sensors, security and accessories (the other devices).
import { resolveRoomTileKind } from '../../compact/rooms/roomTileModel';
import type { RoomEntityBuckets } from './roomsTypes';
import { uniqueStrings } from './roomTextModel';

// Domains the main sections draw; everything else with a tile goes to the
// room's other devices.
const MAIN_SECTION_DOMAINS = new Set([
  'light',
  'switch',
  'input_boolean',
  'climate',
  'fan',
  'media_player',
  'sensor',
  'binary_sensor',
  'lock',
  'camera',
]);

export function createEmptyBuckets(): RoomEntityBuckets {
  return {
    lights: [],
    climates: [],
    fans: [],
    locks: [],
    medias: [],
    switches: [],
    sensors: [],
    covers: [],
    cameras: [],
    weathers: [],
    others: [],
  };
}

export function bucketEntityId(entityId: string, buckets: RoomEntityBuckets) {
  const domain = entityId.split('.')[0];
  if (domain === 'light') {
    buckets.lights.push(entityId);
    return;
  }
  if (domain === 'climate') {
    buckets.climates.push(entityId);
    return;
  }
  if (domain === 'fan') {
    buckets.fans.push(entityId);
    return;
  }
  if (domain === 'lock') {
    buckets.locks.push(entityId);
    return;
  }
  if (domain === 'media_player') {
    buckets.medias.push(entityId);
    return;
  }
  if (domain === 'switch' || domain === 'input_boolean') {
    buckets.switches.push(entityId);
    return;
  }
  if (domain === 'sensor' || domain === 'binary_sensor') {
    buckets.sensors.push(entityId);
    return;
  }
  if (domain === 'cover') {
    buckets.covers.push(entityId);
    return;
  }
  if (domain === 'camera') {
    buckets.cameras.push(entityId);
    return;
  }
  if (domain === 'weather') {
    buckets.weathers.push(entityId);
    return;
  }
  buckets.others.push(entityId);
}

/**
 * The buckets of every area, from the area each entity belongs to. Entities
 * with no area, and those `isExcluded` names, are left out.
 */
export function groupEntitiesByArea(
  entityIds: string[],
  entityAreaByEntityId: Record<string, string>,
  isExcluded: (entityId: string) => boolean,
): Record<string, RoomEntityBuckets> {
  const byArea: Record<string, RoomEntityBuckets> = {};
  entityIds.forEach((entityId) => {
    const areaId = entityAreaByEntityId[entityId];
    if (!areaId || isExcluded(entityId)) {
      return;
    }
    const buckets = byArea[areaId] ?? createEmptyBuckets();
    bucketEntityId(entityId, buckets);
    byArea[areaId] = buckets;
  });
  return byArea;
}

export function filterRoomEntityBuckets(
  buckets: RoomEntityBuckets,
  predicate: (entityId: string) => boolean,
): RoomEntityBuckets {
  return {
    lights: buckets.lights.filter(predicate),
    climates: buckets.climates.filter(predicate),
    fans: buckets.fans.filter(predicate),
    locks: buckets.locks.filter(predicate),
    medias: buckets.medias.filter(predicate),
    switches: buckets.switches.filter(predicate),
    sensors: buckets.sensors.filter(predicate),
    covers: buckets.covers.filter(predicate),
    cameras: buckets.cameras.filter(predicate),
    weathers: buckets.weathers.filter(predicate),
    others: buckets.others.filter(predicate),
  };
}

export function getRoomSectionEntityIds(sectionId: string, buckets: RoomEntityBuckets) {
  if (sectionId === 'lights') {
    return buckets.lights;
  }
  if (sectionId === 'switches') {
    return buckets.switches;
  }
  if (sectionId === 'clima') {
    return [...buckets.climates, ...buckets.fans];
  }
  if (sectionId === 'media') {
    return buckets.medias;
  }
  if (sectionId === 'sensors') {
    return buckets.sensors;
  }
  if (sectionId === 'security') {
    return [...buckets.locks, ...buckets.cameras];
  }
  if (sectionId === 'accessories') {
    return uniqueStrings([
      ...buckets.covers,
      ...buckets.others.filter((entityId) => !entityId.startsWith('automation.')),
    ]);
  }
  return [];
}

export function doesEntityMatchRoomSection(entityId: string, sectionId: string) {
  const domain = entityId.split('.')[0]!;
  if (sectionId === 'lights') {
    return domain === 'light';
  }
  if (sectionId === 'switches') {
    return domain === 'switch' || domain === 'input_boolean';
  }
  // A fan is a comfort device, which is where Home Assistant's own area cards
  // put it, so it belongs to the climate section rather than the switch one.
  if (sectionId === 'clima') {
    return domain === 'climate' || domain === 'fan';
  }
  if (sectionId === 'media') {
    return domain === 'media_player';
  }
  if (sectionId === 'sensors') {
    return domain === 'sensor' || domain === 'binary_sensor';
  }
  if (sectionId === 'security') {
    return domain === 'lock' || domain === 'camera';
  }
  if (sectionId === 'accessories') {
    return !MAIN_SECTION_DOMAINS.has(domain) && resolveRoomTileKind(entityId) !== null;
  }
  return true;
}
