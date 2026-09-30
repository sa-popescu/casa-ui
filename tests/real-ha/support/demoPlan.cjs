// Decides which of the demo integration's devices go into which room, so
// Casa UI generates a Home the specs can check without knowing the demo's
// entity ids or names (both can change between Home Assistant releases, and
// the names are translated into the server language).
//
// Pure: it reads the registries and the states it is given and answers a plan.
// provision.cjs applies it and saves it for the specs.

// The rooms of the test home, in Romanian like the server language. The
// onboarding creates its default areas in that language too; an area with one
// of these names is reused, the rest are created.
const ROOMS = Object.freeze({
  living: 'Sufragerie',
  kitchen: 'Bucătărie',
  bedroom: 'Dormitor',
});

// What each room gets, by entity domain, in order; a domain the registry has
// nothing usable for is skipped (the demo's media players have no unique id,
// so they are not in the registry and cannot be given a room). The bedroom
// holds only the light the specs switch, the one switchable tile there.
const ROOM_CONTENTS = Object.freeze({
  living: ['media_player', 'climate', 'light'],
  kitchen: ['cover', 'switch'],
});

const UNUSABLE_STATES = new Set(['unavailable', 'unknown']);

function domainOf(entityId) {
  return entityId.slice(0, entityId.indexOf('.'));
}

/**
 * The demo entities Casa UI would draw a card for: registered by the demo
 * platform, enabled, visible, not diagnostic or configuration, and with a
 * usable state.
 */
function usableDemoEntities(entityRegistry, states) {
  return entityRegistry
    .filter((entry) => entry.platform === 'demo')
    .filter((entry) => !entry.disabled_by && !entry.hidden_by && !entry.entity_category)
    .filter((entry) => {
      const state = states[entry.entity_id];
      return state !== undefined && !UNUSABLE_STATES.has(state);
    })
    .sort((left, right) => left.entity_id.localeCompare(right.entity_id));
}

/** How many registered entities each device carries. */
function entityCountByDevice(entityRegistry) {
  const counts = new Map();
  for (const entry of entityRegistry) {
    if (!entry.device_id) continue;
    counts.set(entry.device_id, (counts.get(entry.device_id) ?? 0) + 1);
  }
  return counts;
}

/** A device, or the entity itself when it has none; one Home card either way. */
function slotOf(entry) {
  return entry.device_id ? `device:${entry.device_id}` : `entity:${entry.entity_id}`;
}

/**
 * The light the specs switch: off at the start when one is, so the first tap
 * turns it on, and alone on its device, so its room has one control only.
 */
function pickToggleLight(candidates, deviceEntityCounts) {
  const lights = candidates.filter((entry) => domainOf(entry.entity_id) === 'light');
  const alone = lights.filter((entry) => !entry.device_id || deviceEntityCounts.get(entry.device_id) === 1);
  const pool = alone.length > 0 ? alone : lights;
  return pool.find((entry) => entry.state === 'off') ?? pool[0] ?? null;
}

/**
 * The plan: for every room, the entities (and so the devices) that go there,
 * and the light the specs switch.
 *
 * `entityRegistry` is config/entity_registry/list, `states` maps entity ids to
 * their state string.
 */
function planDemoRooms({ entityRegistry, states }) {
  const deviceEntityCounts = entityCountByDevice(entityRegistry);
  const candidates = usableDemoEntities(entityRegistry, states).map((entry) => ({
    ...entry,
    state: states[entry.entity_id],
  }));

  const toggle = pickToggleLight(candidates, deviceEntityCounts);
  if (!toggle) {
    throw new Error('The demo integration registered no usable light; the specs need one to switch.');
  }

  const usedSlots = new Set([slotOf(toggle)]);
  const rooms = [];
  for (const [roomKey, domains] of Object.entries(ROOM_CONTENTS)) {
    const entities = [];
    for (const domain of domains) {
      const pick = candidates.find((entry) => domainOf(entry.entity_id) === domain && !usedSlots.has(slotOf(entry)));
      if (!pick) continue;
      usedSlots.add(slotOf(pick));
      entities.push(pick);
    }
    if (entities.length === 0) {
      throw new Error(`The demo integration registered none of ${domains.join(', ')} for the ${ROOMS[roomKey]} room.`);
    }
    rooms.push({ key: roomKey, name: ROOMS[roomKey], entities });
  }
  rooms.push({ key: 'bedroom', name: ROOMS.bedroom, entities: [toggle] });

  return {
    rooms: rooms.map((room) => ({
      key: room.key,
      name: room.name,
      // One card per device, so at least this many tiles in the room.
      minTiles: new Set(room.entities.map(slotOf)).size,
      entities: room.entities.map((entry) => ({
        entityId: entry.entity_id,
        deviceId: entry.device_id ?? null,
        state: entry.state,
      })),
    })),
    toggle: { entityId: toggle.entity_id, roomName: ROOMS.bedroom, initialState: toggle.state },
  };
}

/**
 * The registry updates that put the plan in place: a device goes to the room
 * with everything on it; an entity without a device goes on its own.
 */
function areaAssignments(plan, areaIdByName) {
  const updates = [];
  const seen = new Set();
  for (const room of plan.rooms) {
    const areaId = areaIdByName.get(room.name);
    if (!areaId) throw new Error(`No area id for the room ${room.name}`);
    for (const entity of room.entities) {
      const message = entity.deviceId
        ? { type: 'config/device_registry/update', device_id: entity.deviceId, area_id: areaId }
        : { type: 'config/entity_registry/update', entity_id: entity.entityId, area_id: areaId };
      const key = entity.deviceId ? `device:${entity.deviceId}` : `entity:${entity.entityId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      updates.push(message);
    }
  }
  return updates;
}

/**
 * The plan with each room named as Home Assistant names its area (an area
 * onboarding created may differ in case), which is the title Home shows.
 */
function withAreaNames(plan, areaNameByRoom) {
  const rename = (name) => areaNameByRoom.get(name) ?? name;
  return {
    ...plan,
    rooms: plan.rooms.map((room) => ({ ...room, name: rename(room.name) })),
    toggle: { ...plan.toggle, roomName: rename(plan.toggle.roomName) },
  };
}

/** The area id of each room name, matching Home Assistant's names without regard to case. */
function matchRoomAreas(areas, roomNames) {
  const byName = new Map();
  for (const name of roomNames) {
    const area = areas.find((candidate) => candidate.name.trim().toLocaleLowerCase('ro') === name.toLocaleLowerCase('ro'));
    if (area) byName.set(name, area.area_id);
  }
  return byName;
}

module.exports = {
  ROOMS,
  planDemoRooms,
  areaAssignments,
  matchRoomAreas,
  withAreaNames,
};
