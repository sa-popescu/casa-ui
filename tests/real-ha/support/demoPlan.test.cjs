// node --test tests/real-ha/support/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { ROOMS, areaAssignments, matchRoomAreas, planDemoRooms, withAreaNames } = require('./demoPlan.cjs');

function entry(entityId, deviceId, extra = {}) {
  return { entity_id: entityId, device_id: deviceId, platform: 'demo', disabled_by: null, hidden_by: null, entity_category: null, ...extra };
}

// Shaped like the demo integration: one device per light, a climate device
// that also carries a sensor, a media player without a device.
const REGISTRY = [
  entry('light.bed_light', 'dev-bed'),
  entry('light.ceiling_lights', 'dev-ceiling'),
  entry('light.kitchen_lights', 'dev-kitchen'),
  entry('light.office_rgbw_lights', 'dev-office'),
  entry('light.office_rgbw_lights_night', 'dev-office'),
  entry('climate.hvac', 'dev-hvac'),
  entry('sensor.hvac_temperature', 'dev-hvac'),
  entry('media_player.living_room', null),
  entry('cover.kitchen_window', 'dev-cover'),
  entry('switch.decorative_lights', 'dev-switch'),
  entry('switch.ac', 'dev-ac', { entity_category: 'config' }),
  entry('light.hidden_lamp', 'dev-hidden', { hidden_by: 'user' }),
  entry('light.other_platform', 'dev-other', { platform: 'hue' }),
];
const STATES = {
  'light.bed_light': 'off',
  'light.ceiling_lights': 'on',
  'light.kitchen_lights': 'on',
  'light.office_rgbw_lights': 'off',
  'light.office_rgbw_lights_night': 'off',
  'climate.hvac': 'cool',
  'sensor.hvac_temperature': '21',
  'media_player.living_room': 'playing',
  'cover.kitchen_window': 'open',
  'switch.decorative_lights': 'on',
  'switch.ac': 'off',
  'light.hidden_lamp': 'off',
  'light.other_platform': 'off',
};

test('the light to switch is off, alone on its device, and alone in the bedroom', () => {
  const plan = planDemoRooms({ entityRegistry: REGISTRY, states: STATES });
  assert.deepEqual(plan.toggle, { entityId: 'light.bed_light', roomName: ROOMS.bedroom, initialState: 'off' });
  const bedroom = plan.rooms.find((room) => room.key === 'bedroom');
  assert.deepEqual(bedroom.entities.map((entity) => entity.entityId), ['light.bed_light']);
  assert.equal(bedroom.minTiles, 1);
});

test('the other rooms get one device per domain, never the same device twice', () => {
  const plan = planDemoRooms({ entityRegistry: REGISTRY, states: STATES });
  const living = plan.rooms.find((room) => room.key === 'living');
  const kitchen = plan.rooms.find((room) => room.key === 'kitchen');
  assert.deepEqual(living.entities.map((entity) => entity.entityId), ['media_player.living_room', 'climate.hvac', 'light.ceiling_lights']);
  assert.equal(living.minTiles, 3);
  // switch.ac is a configuration entity, so the decorative lights are picked.
  assert.deepEqual(kitchen.entities.map((entity) => entity.entityId), ['cover.kitchen_window', 'switch.decorative_lights']);
  assert.deepEqual(plan.rooms.map((room) => room.name), [ROOMS.living, ROOMS.kitchen, ROOMS.bedroom]);
});

test('unavailable, hidden and foreign entities are never picked', () => {
  const states = { ...STATES, 'light.bed_light': 'unavailable' };
  const plan = planDemoRooms({ entityRegistry: REGISTRY, states });
  const picked = plan.rooms.flatMap((room) => room.entities.map((entity) => entity.entityId));
  assert.ok(!picked.includes('light.bed_light'));
  assert.ok(!picked.includes('light.hidden_lamp'));
  assert.ok(!picked.includes('light.other_platform'));
  // light.office_rgbw_lights is off but shares its device; ceiling_lights is alone.
  assert.equal(plan.toggle.entityId, 'light.ceiling_lights');
});

test('without a usable light, or without anything for a room, the plan says so', () => {
  assert.throws(
    () => planDemoRooms({ entityRegistry: REGISTRY.filter((item) => !item.entity_id.startsWith('light.')), states: STATES }),
    /no usable light/,
  );
  assert.throws(
    () => planDemoRooms({ entityRegistry: REGISTRY.filter((item) => !/^(cover|switch)\./.test(item.entity_id)), states: STATES }),
    /Bucătărie/,
  );
});

test('devices move with everything on them; device-less entities move alone', () => {
  const plan = planDemoRooms({ entityRegistry: REGISTRY, states: STATES });
  const areaIds = new Map([[ROOMS.living, 'living'], [ROOMS.kitchen, 'kitchen'], [ROOMS.bedroom, 'bedroom']]);
  assert.deepEqual(areaAssignments(plan, areaIds), [
    { type: 'config/entity_registry/update', entity_id: 'media_player.living_room', area_id: 'living' },
    { type: 'config/device_registry/update', device_id: 'dev-hvac', area_id: 'living' },
    { type: 'config/device_registry/update', device_id: 'dev-ceiling', area_id: 'living' },
    { type: 'config/device_registry/update', device_id: 'dev-cover', area_id: 'kitchen' },
    { type: 'config/device_registry/update', device_id: 'dev-switch', area_id: 'kitchen' },
    { type: 'config/device_registry/update', device_id: 'dev-bed', area_id: 'bedroom' },
  ]);
  assert.throws(() => areaAssignments(plan, new Map()), /No area id/);
});

test('rooms take the names Home Assistant gave their areas', () => {
  const plan = planDemoRooms({ entityRegistry: REGISTRY, states: STATES });
  const renamed = withAreaNames(plan, new Map([[ROOMS.bedroom, 'dormitor'], [ROOMS.living, 'Sufragerie']]));
  assert.deepEqual(renamed.rooms.map((room) => room.name), ['Sufragerie', ROOMS.kitchen, 'dormitor']);
  assert.equal(renamed.toggle.roomName, 'dormitor');
  assert.equal(plan.toggle.roomName, ROOMS.bedroom);
});

test('without registered media players the living room still gets climate and a light', () => {
  const registry = REGISTRY.filter((item) => !item.entity_id.startsWith('media_player.'));
  const living = planDemoRooms({ entityRegistry: registry, states: STATES }).rooms.find((room) => room.key === 'living');
  assert.deepEqual(living.entities.map((entity) => entity.entityId), ['climate.hvac', 'light.ceiling_lights']);
  assert.equal(living.minTiles, 2);
});

test('onboarding areas are matched by name regardless of case', () => {
  const areas = [
    { area_id: 'sufragerie', name: 'sufragerie' },
    { area_id: 'bucatarie', name: 'Bucătărie ' },
    { area_id: 'birou', name: 'Birou' },
  ];
  const matched = matchRoomAreas(areas, Object.values(ROOMS));
  assert.equal(matched.get(ROOMS.living), 'sufragerie');
  assert.equal(matched.get(ROOMS.kitchen), 'bucatarie');
  assert.equal(matched.has(ROOMS.bedroom), false);
});
