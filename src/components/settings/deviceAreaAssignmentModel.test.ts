import { describe, expect, it } from 'vitest';
import type { HaArea } from '../../services/haAreas';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';
import {
  buildDeviceAreaCandidates,
  classifyDeviceForAreaAssignment,
  normalizeAreasForSuggestions,
  normalizeRoomText,
  suggestAreaFromText,
} from './deviceAreaAssignmentModel';

/**
 * A registry shaped like a real installation: most devices are integrations,
 * add-ons and HACS plugins, a good part is already in a room, and a few are
 * disabled, firmware-only or diagnostics-only. Only about twenty real things
 * are left without a room. Built here rather than copied from a house, so it
 * carries nobody's names or addresses.
 */
type SampleRegistry = {
  devices: HaDeviceRegistryEntry[];
  entities: HaEntityRegistryEntry[];
  areas: HaArea[];
};

const SAMPLE_AREAS: HaArea[] = [
  { area_id: 'hol_intrare', name: 'Hol intrare' },
  { area_id: 'dormitor', name: 'Dormitor' },
  { area_id: 'dormitor_oaspeti', name: 'Dormitor oaspeți' },
  { area_id: 'sufragerie', name: 'Sufragerie' },
  { area_id: 'bucatarie', name: 'Bucătărie' },
  { area_id: 'debara', name: 'Debara' },
];

const NAMED_SERVICES = [
  'Sun', 'Home Assistant Core', 'Home Assistant Supervisor', 'Home Assistant Host',
  'Home Assistant Operating System', 'Forecast', 'Mosquitto broker', 'File editor', 'HACS',
  'System Monitor', 'OpenWeatherMap', 'AdGuard Home', 'SpeedTest', 'Backup',
  'Home Assistant Google Drive Backup', 'Music Assistant (BETA)', 'Weather Card', 'Mushroom',
  'card-mod', 'button-card', 'mini-graph-card', 'Studio Code Server', 'Samba share',
];
const SERVICE_COUNT = 110;
// The things that stand in a room but have none yet: name and entity ids.
const UNPLACED_THINGS: Array<[string, string[]]> = [
  ['Bedroom TV', ['media_player.bedroom_tv', 'remote.bedroom_tv']],
  ['Chromecast5673', ['media_player.chromecast5673']],
  ['White Room (Living) TV', ['media_player.white_room_living_tv']],
  ['Kitchen ambient light', ['switch.kitchen_ambient_light', 'sensor.kitchen_ambient_light_power']],
  ['Litiera Zoe', ['switch.litiera_zoe_socket_1', 'sensor.litiera_zoe_power']],
  ['Ceiling fan', ['fan.ceiling_fan', 'light.ceiling_fan_light']],
  ['Cat Feeder', ['button.cat_feeder_feed', 'camera.cat_feeder']],
  ['Coffee machine', ['switch.coffee_machine']],
  ['iPhone - Sam', ['device_tracker.iphone_sam', 'sensor.iphone_sam_battery_level']],
  ['iPhone - Robin', ['device_tracker.iphone_robin', 'sensor.iphone_robin_battery_level']],
  ['Living Room TV', ['media_player.living_room_tv']],
  ['Living Room TV', ['media_player.living_room_tv_2']],
  ['Lampa hol intrare', ['light.lampa_hol_intrare']],
  ['Dormitor oaspeți speaker', ['media_player.dormitor_oaspeti_speaker']],
  ['Air purifier', ['fan.air_purifier']],
  ['Humidifier LV600S', ['humidifier.lv600s']],
  ['Tablet kiosk', ['switch.tablet_kiosk_screen']],
  ['AS-MiTVAESP0[Cast]', ['media_player.as_mitvaesp0_cast']],
];
const PLACED_COUNT = 24;

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function buildSampleRegistry(): SampleRegistry {
  const devices: HaDeviceRegistryEntry[] = [];
  const entities: HaEntityRegistryEntry[] = [];
  const add = (device: HaDeviceRegistryEntry, entityIds: string[], entityCategory?: string) => {
    devices.push(device);
    for (const entityId of entityIds) {
      entities.push({ entityId, deviceId: device.id, ...(entityCategory ? { entityCategory } : {}) });
    }
  };

  for (let index = 0; index < SERVICE_COUNT; index += 1) {
    const name = NAMED_SERVICES[index] ?? `Dashboard card ${index}`;
    // Integrations and plugins: a service device whose entities are mostly
    // categorised, and now and then a plain sensor (a weather reading).
    add({ id: `service-${index}`, name, entryType: 'service' }, [`update.${slug(name)}_update`], 'config');
    if (index % 5 === 0) entities.push({ entityId: `sensor.${slug(name)}_status`, deviceId: `service-${index}` });
  }
  add({ id: 'rpi5', name: 'Raspberry Pi 5' }, ['update.raspberry_pi_5_firmware']);
  add({ id: 'rpi', name: 'Raspberry Pi' }, ['update.raspberry_pi_os']);
  add({ id: 'dongle', name: 'SONOFF Dongle Plus MG24' }, ['sensor.dongle_mac_rx_broadcast', 'sensor.dongle_ezsp_free_buffers'], 'diagnostic');
  add({ id: 'ping', name: 'Internet Connection' }, ['binary_sensor.internet_connection'], 'diagnostic');
  add({ id: 'remote-old', name: 'Old remote' }, []);
  add({ id: 'fridge-old', name: 'Refrigerator', disabledBy: 'user' }, ['binary_sensor.refrigerator_door']);
  add({ id: 'tv-old', name: 'Old TV', disabledBy: 'config_entry' }, ['media_player.old_tv']);
  add({ id: 'plug-spare', name: 'Spare plug', disabledBy: 'user' }, ['switch.spare_plug']);
  for (let index = 0; index < PLACED_COUNT; index += 1) {
    const area = SAMPLE_AREAS[index % SAMPLE_AREAS.length]?.area_id ?? 'debara';
    add({ id: `placed-${index}`, name: `TRADFRI bulb ${index}`, areaId: area }, [`light.tradfri_bulb_${index}`]);
  }
  UNPLACED_THINGS.forEach(([name, entityIds], index) => {
    add({ id: `thing-${index}`, name }, entityIds);
  });
  return { devices, entities, areas: SAMPLE_AREAS };
}

const sample = buildSampleRegistry();

const UNNAMED = 'Unnamed device';

/* ------------------------------------------------------------------ */
/* The registry shapes the filter has to tell apart                    */
/* ------------------------------------------------------------------ */

describe('classifyDeviceForAreaAssignment', () => {
  it('excludes a HACS frontend plugin', () => {
    // What HACS registers for a Lovelace card: a service device whose only
    // entities are the enable switch and its update channel, both categorised.
    const device: HaDeviceRegistryEntry = {
      id: 'hacs-weather-card',
      name: 'Weather Card',
      entryType: 'service',
    };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'switch.weather_card', deviceId: device.id, entityCategory: 'config' },
      { entityId: 'update.weather_card_update', deviceId: device.id, entityCategory: 'config' },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBe('service_device');
  });

  it('excludes a phone running the Home Assistant app', () => {
    const device: HaDeviceRegistryEntry = { id: 'phone', name: 'iPhone', model: 'iPhone16,2' };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'device_tracker.iphone', deviceId: device.id, platform: 'mobile_app' },
      { entityId: 'sensor.iphone_battery_level', deviceId: device.id, platform: 'mobile_app' },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBe('portable_device');
  });

  it('excludes a GPS tracker but keeps a router-tracked TV', () => {
    const tracker: HaDeviceRegistryEntry = { id: 'icloud-watch', name: 'Apple Watch' };
    expect(
      classifyDeviceForAreaAssignment(tracker, [
        { entityId: 'device_tracker.apple_watch', deviceId: tracker.id, platform: 'icloud' },
      ]),
    ).toBe('portable_device');
    const tv: HaDeviceRegistryEntry = { id: 'tv', name: 'TV' };
    expect(
      classifyDeviceForAreaAssignment(tv, [
        { entityId: 'device_tracker.tv', deviceId: tv.id, platform: 'unifi' },
        { entityId: 'media_player.tv', deviceId: tv.id, platform: 'webostv' },
      ]),
    ).toBeNull();
  });

  it('excludes Casa UI browsers and Sendspin web players', () => {
    const browser: HaDeviceRegistryEntry = {
      id: 'browser', name: 'Casa UI Browser iPhone', manufacturer: 'Casa UI', model: 'Browser',
    };
    expect(
      classifyDeviceForAreaAssignment(browser, [
        { entityId: 'media_player.casa_ui_browser_iphone', deviceId: browser.id, platform: 'casaui' },
      ]),
    ).toBe('portable_device');
    const web: HaDeviceRegistryEntry = { id: 'web', name: 'Web (Edge on Windows)', manufacturer: 'Sendspin' };
    expect(
      classifyDeviceForAreaAssignment(web, [
        { entityId: 'media_player.web_edge', deviceId: web.id, platform: 'music_assistant' },
      ]),
    ).toBe('portable_device');
  });

  it('excludes a device whose only entities are updates', () => {
    const device: HaDeviceRegistryEntry = { id: 'rpi5', name: 'Raspberry Pi 5' };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'update.raspberry_pi_5_firmware', deviceId: device.id },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBe('update_only');
  });

  it('excludes a locationless service such as Sun', () => {
    const device: HaDeviceRegistryEntry = { id: 'sun', name: 'Sun', entryType: 'service' };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'sensor.sun_next_dawn', deviceId: device.id, entityCategory: 'diagnostic' },
      { entityId: 'sensor.sun_next_dusk', deviceId: device.id, entityCategory: 'diagnostic' },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBe('service_device');
  });

  it('excludes hardware that exposes nothing but diagnostics', () => {
    // A Zigbee coordinator: real hardware, but every entity is a link-quality
    // counter, so there is no control to place.
    const device: HaDeviceRegistryEntry = { id: 'dongle', name: 'SONOFF Dongle Plus MG24' };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'sensor.dongle_mac_rx_broadcast', deviceId: device.id, entityCategory: 'diagnostic' },
      { entityId: 'sensor.dongle_ezsp_free_buffers', deviceId: device.id, entityCategory: 'diagnostic' },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBe('no_placeable_entity');
  });

  it('keeps a real smart plug', () => {
    const device: HaDeviceRegistryEntry = {
      id: 'arlec-plug',
      nameByUser: 'Kitchen ambient light',
      manufacturer: 'Arlec',
    };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'switch.advanced_energy_monitoring_smartplug', deviceId: device.id },
      { entityId: 'sensor.advanced_energy_monitoring_smartplug_power', deviceId: device.id },
      { entityId: 'sensor.advanced_energy_monitoring_smartplug_rssi', deviceId: device.id, entityCategory: 'diagnostic' },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBeNull();
  });

  it('keeps a media player that carries a single entity', () => {
    const device: HaDeviceRegistryEntry = { id: 'cast', name: 'Chromecast5673', manufacturer: 'Google Inc.' };
    const entities: HaEntityRegistryEntry[] = [
      { entityId: 'media_player.chromecast5673', deviceId: device.id },
    ];
    expect(classifyDeviceForAreaAssignment(device, entities)).toBeNull();
  });

  it('skips a device that already has an area, and a disabled one', () => {
    expect(
      classifyDeviceForAreaAssignment({ id: 'a', name: 'Fridge', areaId: 'bucatarie_2' }, [
        { entityId: 'binary_sensor.refrigerator_door', deviceId: 'a' },
      ]),
    ).toBe('already_placed');
    expect(
      classifyDeviceForAreaAssignment({ id: 'b', name: 'Old TV', disabledBy: 'user' }, [
        { entityId: 'media_player.old_tv', deviceId: 'b' },
      ]),
    ).toBe('device_disabled');
  });

  it('ignores entities that are hidden or disabled', () => {
    const device: HaDeviceRegistryEntry = { id: 'ghost', name: 'Ghost' };
    expect(
      classifyDeviceForAreaAssignment(device, [
        { entityId: 'media_player.ghost', deviceId: device.id, disabledBy: 'user' },
        { entityId: 'switch.ghost', deviceId: device.id, hiddenBy: 'user' },
      ]),
    ).toBe('no_placeable_entity');
  });
});

/* ------------------------------------------------------------------ */
/* Suggestions                                                         */
/* ------------------------------------------------------------------ */

describe('suggestAreaFromText', () => {
  const areas = normalizeAreasForSuggestions([
    { area_id: 'hol_intrare', name: 'Hol intrare' },
    { area_id: 'dormitor', name: 'Dormitor' },
    { area_id: 'dormitor_oaspeti', name: 'Dormitor oaspeți' },
    { area_id: 'sufragerie', name: 'Sufragerie' },
    { area_id: 'bucatarie_2', name: 'Bucatarie' },
  ]);

  it('matches an area name written with different diacritics', () => {
    expect(suggestAreaFromText('Lumina hol intrare', areas)?.areaId).toBe('hol_intrare');
    expect(normalizeRoomText('Bucătărie')).toBe('bucatarie');
    expect(normalizeRoomText('Sufragerie (Brădet)')).toBe('sufragerie bradet');
  });

  it('translates an English room word onto a Romanian area', () => {
    expect(suggestAreaFromText('Bedroom TV media_player bedroom_tv', areas)).toEqual({
      areaId: 'dormitor',
      areaName: 'Dormitor',
      basis: 'room_word',
    });
    expect(suggestAreaFromText('Kitchen ambient light', areas)?.areaId).toBe('bucatarie_2');
  });

  it('prefers the most specific area name the device spells out', () => {
    // "Dormitor oaspeți speaker" names both "Dormitor" and "Dormitor oaspeți", and it
    // means the second one.
    expect(suggestAreaFromText('Dormitor oaspeți speaker', areas)?.areaId).toBe('dormitor_oaspeti');
    // Spelled out only as far as the shorter name, it means the shorter one.
    expect(suggestAreaFromText('Lampa dormitor', areas)?.areaId).toBe('dormitor');
  });

  it('prefers the plainly named area when only a room word is available', () => {
    // "Dormitor" and "Dormitor oaspeți" both answer to the bedroom word; only the
    // first is named after the room alone, so it wins.
    expect(suggestAreaFromText('Bedroom speaker', areas)?.areaId).toBe('dormitor');
  });

  it('gives up when two areas fit equally well', () => {
    const twoBedrooms = normalizeAreasForSuggestions([
      { area_id: 'dormitor_oaspeti', name: 'Dormitor oaspeți' },
      { area_id: 'dormitor_copii', name: 'Dormitor copii' },
    ]);
    expect(suggestAreaFromText('Bedroom TV', twoBedrooms)).toBeNull();
  });

  it('says nothing about a device whose name carries no room', () => {
    expect(suggestAreaFromText('Litiera Zoe switch smartplug', areas)).toBeNull();
    expect(suggestAreaFromText('AS-MiTVAESP0[Cast]', areas)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* A whole installation                                                */
/* ------------------------------------------------------------------ */

describe('buildDeviceAreaCandidates on a whole registry', () => {
  const report = buildDeviceAreaCandidates({
    devices: sample.devices,
    entities: sample.entities,
    areas: sample.areas,
    unnamedLabel: UNNAMED,
  });

  it('turns a registry of 160 devices into a list someone can finish', () => {
    expect(sample.devices.length).toBe(SERVICE_COUNT + 8 + PLACED_COUNT + UNPLACED_THINGS.length);
    expect(report.unplacedCount).toBe(sample.devices.length - PLACED_COUNT);
    // The point of the whole filter: tens, not hundreds.
    expect(report.candidates.length).toBe(UNPLACED_THINGS.length);
  });

  it('accounts for everything it dropped', () => {
    const dropped = Object.values(report.excludedByReason).reduce((sum, count) => sum + count, 0);
    expect(dropped + report.candidates.length).toBe(sample.devices.length);
    // Integration, add-on and HACS plugin rows are the bulk of the noise.
    expect(report.excludedByReason).toEqual({
      already_placed: PLACED_COUNT,
      device_disabled: 3,
      no_entities: 1,
      service_device: SERVICE_COUNT,
      portable_device: 0,
      update_only: 2,
      no_placeable_entity: 2,
    });
  });

  it('keeps the things that stand in a room', () => {
    const names = report.candidates.map((candidate) => candidate.name);
    for (const expected of [
      'Bedroom TV',
      'Chromecast5673',
      'White Room (Living) TV',
      'Kitchen ambient light',
      'Litiera Zoe',
      'Ceiling fan',
      'Cat Feeder',
      'Coffee machine',
      'iPhone - Sam',
      'iPhone - Robin',
    ]) {
      expect(names.some((name) => normalizeRoomText(name) === normalizeRoomText(expected))).toBe(true);
    }
    // Two rows can reach the list under the same name.
    expect(names.filter((name) => name === 'Living Room TV').length).toBe(2);
  });

  it('drops the services that have no place in a house', () => {
    const names = new Set(report.candidates.map((candidate) => candidate.name));
    for (const excluded of [
      'Sun',
      'System Monitor',
      'OpenWeatherMap',
      'AdGuard Home',
      'SpeedTest',
      'Backup',
      'Home Assistant Google Drive Backup',
      'Music Assistant (BETA)',
      'Raspberry Pi',
      'Raspberry Pi 5',
      'HACS',
      'Weather Card',
    ]) {
      expect(names.has(excluded)).toBe(false);
    }
  });

  it('suggests a room only for the handful that name one', () => {
    const suggested = report.candidates.filter((candidate) => candidate.suggestion);
    // Most rows are blank on purpose; the value is the short list, not the guess.
    expect(suggested.length).toBeGreaterThanOrEqual(5);
    expect(suggested.length).toBeLessThan(report.candidates.length / 2);

    const byName = new Map(
      report.candidates.map((candidate) => [candidate.name, candidate.suggestion?.areaName ?? null]),
    );
    expect(byName.get('Bedroom TV')).toBe('Dormitor');
    expect(byName.get('Kitchen ambient light')).toBe('Bucătărie');
    expect(byName.get('White Room (Living) TV')).toBe('Sufragerie');
    expect(byName.get('Lampa hol intrare')).toBe('Hol intrare');
    expect(byName.get('Dormitor oaspeți speaker')).toBe('Dormitor oaspeți');
    expect(byName.get('Litiera Zoe')).toBeNull();
    expect(byName.get('Chromecast5673')).toBeNull();
  });

  it('puts the rows that take one tap first', () => {
    const firstBlank = report.candidates.findIndex((candidate) => !candidate.suggestion);
    const lastSuggested = report.candidates.reduce(
      (last, candidate, index) => (candidate.suggestion ? index : last),
      -1,
    );
    expect(firstBlank).toBeGreaterThan(lastSuggested);
  });
});
