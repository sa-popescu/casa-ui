import { describe, expect, it } from 'vitest';
import type { HaArea } from './haAreas';
import { at } from '../test/must';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from './haRegistryPresentation';
import { generateDashboardPlan } from './dashboardGenerator';
import { isGeneratedSectionId, resolveGeneratedSectionColumns, usesGeneratedSectionSpan } from './generator/generatedSections';
import type { DashboardGeneratorInput, DashboardGeneratorPlan } from './generator/generatorTypes';

/**
 * A small house: the bedroom with the ceiling fan and the nursery camera, the
 * hallway with the entrance camera, and one light in the cellar of a second
 * home.
 */
const AREAS: HaArea[] = [
  { area_id: 'dormitor', name: 'Dormitor', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'hol_intrare', name: 'Hol intrare', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'beci', name: 'Beci', floor_id: 'bradet_beci' },
];

const DEVICES: HaDeviceRegistryEntry[] = [
  { id: 'dev_fan', name: 'Ceiling fan', areaId: 'dormitor' },
  { id: 'dev_bebe', name: 'NurseryCam', areaId: 'dormitor' },
  { id: 'dev_entrance', name: 'Tapo-Entrance', areaId: 'hol_intrare' },
];

const ENTITIES: HaEntityRegistryEntry[] = [
  { entityId: 'fan.ceiling_fan', deviceId: 'dev_fan' },
  { entityId: 'light.ceiling_fan', deviceId: 'dev_fan', name: 'Lumină ventilator' },
  { entityId: 'select.ceiling_fan_temporizator', deviceId: 'dev_fan', entityCategory: 'config' },
  { entityId: 'camera.nurserycam_hd', deviceId: 'dev_bebe' },
  { entityId: 'switch.nurserycam_privacy', deviceId: 'dev_bebe' },
  { entityId: 'sensor.nurserycam_temperature', deviceId: 'dev_bebe', deviceClass: 'temperature' },
  { entityId: 'camera.tapo_entrance_hd', deviceId: 'dev_entrance' },
  { entityId: 'camera.tapo_entrance_sd_direct', deviceId: 'dev_entrance' },
  { entityId: 'switch.tapo_entrance_privacy', deviceId: 'dev_entrance' },
  { entityId: 'light.beci', areaId: 'beci' },
];

const STATES: DashboardGeneratorInput['states'] = {
  'fan.ceiling_fan': { state: 'off' },
  'light.ceiling_fan': { state: 'on', rawAttributes: { friendly_name: 'Lumină ventilator' } },
  'select.ceiling_fan_temporizator': { state: 'cancel' },
  // The baby camera is offline, and so is the reading it carries.
  'camera.nurserycam_hd': { state: 'unavailable' },
  'switch.nurserycam_privacy': { state: 'off' },
  'sensor.nurserycam_temperature': { state: 'unavailable' },
  'camera.tapo_entrance_hd': { state: 'idle' },
  'camera.tapo_entrance_sd_direct': { state: 'idle' },
  'switch.tapo_entrance_privacy': { state: 'off' },
  'light.beci': { state: 'off' },
};

const plan = (overrides: Partial<DashboardGeneratorInput> = {}): DashboardGeneratorPlan =>
  generateDashboardPlan({ areas: AREAS, devices: DEVICES, entities: ENTITIES, states: STATES, ...overrides });

const entityIdsInRoom = (result: DashboardGeneratorPlan, areaId: string) => {
  const room = result.rooms.find((entry) => entry.areaId === areaId);
  return result.widgets.filter((entry) => entry.parentSectionId === room?.sectionId).map((entry) => entry.entityId);
};

describe('generateDashboardPlan', () => {
  it('gives the ceiling fan its fan card and its lamp, and nothing it only configures', () => {
    expect(entityIdsInRoom(plan(), 'dormitor')).toEqual(['light.ceiling_fan', 'fan.ceiling_fan']);
  });

  it('places one card per camera, never its privacy switch', () => {
    expect(entityIdsInRoom(plan(), 'hol_intrare')).toEqual(['camera.tapo_entrance_hd']);
  });

  it('holds an offline device back without promoting its accessories, and counts it', () => {
    const result = plan();
    const placed = result.widgets.map((entry) => entry.entityId);
    expect(placed).not.toContain('camera.nurserycam_hd');
    expect(placed).not.toContain('sensor.nurserycam_temperature');
    // The camera is what the device is for, even while it is offline.
    expect(placed).not.toContain('switch.nurserycam_privacy');
    expect(result.skippedUnavailableCount).toBe(2);
  });

  it('does not count a slot as held back when a live entity filled it', () => {
    const result = plan({
      states: { ...STATES, 'camera.tapo_entrance_sd_direct': { state: 'unavailable' } },
    });
    expect(entityIdsInRoom(result, 'hol_intrare')).toEqual(['camera.tapo_entrance_hd']);
    expect(result.skippedUnavailableCount).toBe(2);
  });

  it('keeps to the areas of the home being looked at', () => {
    const result = plan({ allowedAreaIds: ['dormitor', 'hol_intrare'] });
    expect(result.rooms.map((room) => room.name)).toEqual(['Dormitor', 'Hol intrare']);
  });

  it('produces the same ids on every run, and marks its sections as its own', () => {
    const first = plan();
    const second = plan();
    expect(second.widgets.map((entry) => entry.id)).toEqual(first.widgets.map((entry) => entry.id));
    expect(first.sections.every((entry) => isGeneratedSectionId(entry.id))).toBe(true);
    expect(new Set(first.widgets.map((entry) => entry.id)).size).toBe(first.widgets.length);
  });

  it('lets a light group stand for members that all sit in the same room', () => {
    const result = generateDashboardPlan({
      areas: [{ area_id: 'sufragerie', name: 'Sufragerie', floor_id: 'acasa_strada_lalelelor_12' }],
      devices: [
        { id: 'dev_bulb_04', name: 'Bulb 04', areaId: 'sufragerie' },
        { id: 'dev_bulb_05', name: 'Bulb 05', areaId: 'sufragerie' },
      ],
      entities: [
        { entityId: 'light.living_room_lights', areaId: 'sufragerie', platform: 'group' },
        { entityId: 'light.ikea_tradfri_bulb_04', deviceId: 'dev_bulb_04', platform: 'zha' },
        { entityId: 'light.ikea_tradfri_bulb_05', deviceId: 'dev_bulb_05', platform: 'zha' },
      ],
      states: {
        'light.living_room_lights': {
          state: 'off',
          rawAttributes: { entity_id: ['light.ikea_tradfri_bulb_04', 'light.ikea_tradfri_bulb_05'] },
        },
        'light.ikea_tradfri_bulb_04': { state: 'off' },
        'light.ikea_tradfri_bulb_05': { state: 'off' },
      },
    });
    expect(result.widgets.map((entry) => entry.entityId)).toEqual(['light.living_room_lights']);
  });

  it('keeps the members when the group reaches into another room', () => {
    const result = generateDashboardPlan({
      areas: [
        { area_id: 'sufragerie', name: 'Sufragerie' },
        { area_id: 'hol', name: 'Hol' },
      ],
      devices: [],
      entities: [
        { entityId: 'light.all_lights', areaId: 'sufragerie', platform: 'group' },
        { entityId: 'light.sufragerie_bec', areaId: 'sufragerie' },
        { entityId: 'light.hol_bec', areaId: 'hol' },
      ],
      states: {
        'light.all_lights': { state: 'off', rawAttributes: { entity_id: ['light.sufragerie_bec', 'light.hol_bec'] } },
        'light.sufragerie_bec': { state: 'off' },
        'light.hol_bec': { state: 'off' },
      },
    });
    const room = result.rooms.find((entry) => entry.areaId === 'sufragerie');
    const placed = result.widgets.filter((entry) => entry.parentSectionId === room?.sectionId).map((entry) => entry.entityId);
    expect(placed).toEqual(['light.all_lights', 'light.sufragerie_bec']);
  });

  it('gives one screen one card: the player that is playing, otherwise the most capable integration', () => {
    const tvDevices: HaDeviceRegistryEntry[] = [
      { id: 'tv_ma', name: 'Living Room TV', areaId: 'sufragerie' },
      { id: 'tv_airplay', name: 'Living Room TV+', areaId: 'sufragerie' },
      { id: 'tv_cast', name: 'Living Room TV', areaId: 'sufragerie' },
      { id: 'tv_bravia', name: 'Sony KD-55XE8577', areaId: 'sufragerie' },
      { id: 'tv_adb', name: 'Android TV living room', areaId: 'sufragerie' },
    ];
    const tvEntities: HaEntityRegistryEntry[] = [
      { entityId: 'media_player.living_room_tv', deviceId: 'tv_ma', platform: 'music_assistant' },
      { entityId: 'media_player.living_room_tv_2', deviceId: 'tv_airplay', platform: 'music_assistant' },
      { entityId: 'media_player.living_room_tv_google_cast', deviceId: 'tv_cast', platform: 'cast' },
      { entityId: 'media_player.bravia_living_room', deviceId: 'tv_bravia', platform: 'braviatv' },
      { entityId: 'media_player.android_tv_living_room', deviceId: 'tv_adb', platform: 'androidtv' },
    ];
    const idleStates: DashboardGeneratorInput['states'] = Object.fromEntries(
      tvEntities.map((entry) => [entry.entityId, { state: 'off' }]),
    );
    const input = {
      areas: [{ area_id: 'sufragerie', name: 'Sufragerie' }],
      devices: tvDevices,
      entities: tvEntities,
    };

    const idle = generateDashboardPlan({ ...input, states: idleStates });
    expect(idle.widgets.map((entry) => entry.entityId)).toEqual(['media_player.bravia_living_room']);

    const casting = generateDashboardPlan({
      ...input,
      states: { ...idleStates, 'media_player.living_room_tv_google_cast': { state: 'playing' } },
    });
    expect(casting.widgets.map((entry) => entry.entityId)).toEqual(['media_player.living_room_tv_google_cast']);
  });

  it('records the live state a card was generated with', () => {
    const lamp = plan().widgets.find((entry) => entry.entityId === 'light.ceiling_fan');
    expect(lamp?.isOn).toBe(true);
    expect(lamp?.status).toBe('on');
  });

  it('lays the rooms out in two columns of equal width, each room under the shorter column', () => {
    const result = plan();
    expect(result.sections.map((entry) => entry.layout)).toEqual([
      { i: 'section-generated-dormitor', x: 0, y: 0, w: 6, h: 4 },
      { i: 'section-generated-hol_intrare', x: 6, y: 0, w: 6, h: 4 },
      { i: 'section-generated-beci', x: 0, y: 4, w: 6, h: 2 },
    ]);
    expect(result.sections.every((entry) => usesGeneratedSectionSpan(entry))).toBe(true);
  });

  it('gives a generated section half of a wide canvas and all of a narrow one', () => {
    expect([12, 8, 6, 4, 2].map((cols) => resolveGeneratedSectionColumns(cols))).toEqual([6, 4, 6, 4, 2]);
  });

  it('keeps a width someone set by hand', () => {
    const section = at(plan().sections, 0);
    expect(usesGeneratedSectionSpan({ ...section, stackColumns: 4 })).toBe(false);
  });
});
