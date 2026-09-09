import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HaArea } from '../../hooks/useHaLiveConnection';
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
 * The real registries of the installation Casa UI runs on, reduced to the
 * fields the filter reads. Entities are kept only for devices that have no
 * area, since a placed device is excluded before its entities are looked at.
 *
 * Regenerate from Home Assistant with:
 *   ssh haos "cat /config/.storage/core.device_registry"  (and entity/area)
 * Never write back to those files.
 */
type RegistrySnapshot = {
  devices: HaDeviceRegistryEntry[];
  entities: HaEntityRegistryEntry[];
  areas: HaArea[];
};

const snapshot: RegistrySnapshot = JSON.parse(
  readFileSync(
    path.join(
      process.cwd(),
      'src/components/settings/__fixtures__/haRegistrySnapshot.json',
    ),
    'utf8',
  ),
);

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
    { area_id: 'dormitor_alex', name: 'Dormitor Alex' },
    { area_id: 'sufragerie', name: 'Sufragerie' },
    { area_id: 'bucatarie_2', name: 'Bucatarie' },
  ]);

  it('matches an area name written with different diacritics', () => {
    expect(suggestAreaFromText('Lumina hol intrare', areas)?.areaId).toBe('hol_intrare');
    expect(normalizeRoomText('Bucătărie')).toBe('bucatarie');
    expect(normalizeRoomText('Sufragerie (Răzmirești)')).toBe('sufragerie razmiresti');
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
    // "Dormitor Alex speaker" names both "Dormitor" and "Dormitor Alex", and it
    // means the second one.
    expect(suggestAreaFromText('Dormitor Alex speaker', areas)?.areaId).toBe('dormitor_alex');
    // Spelled out only as far as the shorter name, it means the shorter one.
    expect(suggestAreaFromText('Lampa dormitor', areas)?.areaId).toBe('dormitor');
  });

  it('prefers the plainly named area when only a room word is available', () => {
    // "Dormitor" and "Dormitor Alex" both answer to the bedroom word; only the
    // first is named after the room alone, so it wins.
    expect(suggestAreaFromText('Bedroom speaker', areas)?.areaId).toBe('dormitor');
  });

  it('gives up when two areas fit equally well', () => {
    const twoBedrooms = normalizeAreasForSuggestions([
      { area_id: 'dormitor_alex', name: 'Dormitor Alex' },
      { area_id: 'dormitor_andreea', name: 'Dormitor Andreea' },
    ]);
    expect(suggestAreaFromText('Bedroom TV', twoBedrooms)).toBeNull();
  });

  it('says nothing about a device whose name carries no room', () => {
    expect(suggestAreaFromText('Litiera Akos switch smartplug', areas)).toBeNull();
    expect(suggestAreaFromText('AS-MiTVAESP0[Cast]', areas)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* The real installation                                               */
/* ------------------------------------------------------------------ */

describe('buildDeviceAreaCandidates on the real registry', () => {
  const report = buildDeviceAreaCandidates({
    devices: snapshot.devices,
    entities: snapshot.entities,
    areas: snapshot.areas,
    unnamedLabel: UNNAMED,
  });

  it('turns a registry of 175 devices into a list someone can finish', () => {
    expect(snapshot.devices.length).toBe(175);
    expect(report.unplacedCount).toBe(139);
    // The point of the whole filter: twenties, not hundreds.
    expect(report.candidates.length).toBeGreaterThanOrEqual(15);
    expect(report.candidates.length).toBeLessThan(30);
  });

  it('accounts for everything it dropped', () => {
    const dropped = Object.values(report.excludedByReason).reduce((sum, count) => sum + count, 0);
    expect(dropped + report.candidates.length).toBe(snapshot.devices.length);
    // Integration, add-on and HACS plugin rows are the bulk of the noise.
    expect(report.excludedByReason.service_device).toBeGreaterThan(100);
    expect(report.excludedByReason.update_only).toBeGreaterThan(0);
  });

  it('keeps the things that stand in a room', () => {
    const names = report.candidates.map((candidate) => candidate.name);
    for (const expected of [
      'Bedroom TV',
      'Chromecast5673',
      'White Room (Living) TV',
      'Kitchen ambient light',
      'Litiera Akos',
      'Ceiling fan',
      'Cat Feeder',
      'Smart Milk Formula Maker',
      'iPhone - Andrei',
      'iPhone - Andreea',
    ]) {
      expect(names.some((name) => normalizeRoomText(name) === normalizeRoomText(expected))).toBe(true);
    }
    // Two Sony Bravia rows reach the list under the same name.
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
    expect(byName.get('Kitchen ambient light')).toBe('Bucătarie');
    expect(byName.get('White Room (Living) TV')).toBe('Sufragerie');
    expect(byName.get('Litiera Ákos')).toBeNull();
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
