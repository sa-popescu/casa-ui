import { describe, expect, it } from 'vitest';
import type { HaArea } from './haAreas';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from './haRegistryPresentation';
import { generateDashboardPlan } from './dashboardGenerator';
import type { DashboardGeneratorInput } from './generator/generatorTypes';
import { MAX_ACTION_CARDS_PER_ROOM } from './generator/roomLimits';

// The scenes, helpers and appliances that used to reach neither Home nor search.

const AREAS: HaArea[] = [{ area_id: 'living', name: 'Living' }];

function run(devices: HaDeviceRegistryEntry[], entities: HaEntityRegistryEntry[], states: DashboardGeneratorInput['states']) {
  return generateDashboardPlan({ areas: AREAS, devices, entities, states });
}

const cardsByEntity = (result: ReturnType<typeof run>) =>
  Object.fromEntries(result.widgets.map((widget) => [widget.entityId, widget.kind]));

describe('generateDashboardPlan, the kinds added for the compact Home', () => {
  it('gives scenes, scripts and helpers a card of their own', () => {
    const result = run(
      [],
      [
        { entityId: 'scene.movie', areaId: 'living' },
        { entityId: 'script.goodnight', areaId: 'living' },
        { entityId: 'input_button.doorbell_test', areaId: 'living' },
        { entityId: 'input_boolean.guest_mode', areaId: 'living' },
        { entityId: 'input_number.blinds_level', areaId: 'living' },
        { entityId: 'input_select.house_mode', areaId: 'living' },
      ],
      {
        'scene.movie': { state: 'unknown' },
        'script.goodnight': { state: 'off' },
        'input_button.doorbell_test': { state: 'unknown' },
        'input_boolean.guest_mode': { state: 'off' },
        'input_number.blinds_level': { state: '40' },
        'input_select.house_mode': { state: 'Home' },
      },
    );
    expect(cardsByEntity(result)).toEqual({
      'input_boolean.guest_mode': 'switch',
      'input_select.house_mode': 'select',
      'input_number.blinds_level': 'number',
      'input_button.doorbell_test': 'action',
      'scene.movie': 'action',
      'script.goodnight': 'action',
    });
    // Settings and scenes come after the devices, in that order.
    expect(result.widgets.map((widget) => widget.kind)).toEqual(['switch', 'select', 'number', 'action', 'action', 'action']);
  });

  it('gives a humidifier, a water heater, a valve and a siren their own card, not their accessories', () => {
    const result = run(
      [
        { id: 'humidifier', name: 'LV600S', areaId: 'living' },
        { id: 'boiler', name: 'Boiler', areaId: 'living' },
        { id: 'valve', name: 'Water valve', areaId: 'living' },
        { id: 'siren', name: 'Siren', areaId: 'living' },
      ],
      [
        { entityId: 'humidifier.lv600s', deviceId: 'humidifier' },
        { entityId: 'switch.lv600s_display', deviceId: 'humidifier' },
        { entityId: 'number.lv600s_mist_level', deviceId: 'humidifier' },
        { entityId: 'water_heater.boiler', deviceId: 'boiler' },
        { entityId: 'valve.main_water', deviceId: 'valve' },
        { entityId: 'switch.main_water_relay', deviceId: 'valve' },
        { entityId: 'siren.hall', deviceId: 'siren' },
        { entityId: 'select.hall_siren_volume', deviceId: 'siren', entityCategory: 'config' },
      ],
      {
        'humidifier.lv600s': { state: 'on' },
        'switch.lv600s_display': { state: 'on' },
        'number.lv600s_mist_level': { state: '3' },
        'water_heater.boiler': { state: 'eco' },
        'valve.main_water': { state: 'open' },
        'switch.main_water_relay': { state: 'on' },
        'siren.hall': { state: 'off' },
        'select.hall_siren_volume': { state: 'low' },
      },
    );
    expect(cardsByEntity(result)).toEqual({
      'humidifier.lv600s': 'humidifier',
      'water_heater.boiler': 'water_heater',
      'valve.main_water': 'valve',
      'siren.hall': 'siren',
    });
  });

  it('keeps a camera the card of its device, with its siren, buttons and settings inside it', () => {
    const result = run(
      [{ id: 'cam', name: 'Tapo', areaId: 'living' }],
      [
        { entityId: 'camera.tapo_hd', deviceId: 'cam' },
        { entityId: 'siren.tapo', deviceId: 'cam' },
        { entityId: 'button.tapo_alarm_start', deviceId: 'cam' },
        { entityId: 'select.tapo_night_vision', deviceId: 'cam' },
        { entityId: 'button.tapo_reboot', deviceId: 'cam', entityCategory: 'config' },
      ],
      {
        'camera.tapo_hd': { state: 'idle' },
        'siren.tapo': { state: 'off' },
        'button.tapo_alarm_start': { state: 'unknown' },
        'select.tapo_night_vision': { state: 'auto' },
        'button.tapo_reboot': { state: 'unknown' },
      },
    );
    expect(cardsByEntity(result)).toEqual({ 'camera.tapo_hd': 'camera' });
  });

  it('lets a button be a device card only when the device has nothing else', () => {
    const result = run(
      [{ id: 'feeder', name: 'Cat feeder', areaId: 'living' }],
      [
        { entityId: 'button.cat_feeder_feed', deviceId: 'feeder' },
        { entityId: 'number.cat_feeder_portions', deviceId: 'feeder' },
        { entityId: 'button.cat_feeder_restart', deviceId: 'feeder', entityCategory: 'config' },
      ],
      {
        'button.cat_feeder_feed': { state: 'unknown' },
        'number.cat_feeder_portions': { state: '2' },
        'button.cat_feeder_restart': { state: 'unknown' },
      },
    );
    expect(cardsByEntity(result)).toEqual({ 'button.cat_feeder_feed': 'action' });
  });

  it('shows a few scripts per room, never so many that they push a device out', () => {
    const scripts = Array.from({ length: 7 }, (_, index) => `script.routine_${index}`);
    const result = run(
      [],
      [{ entityId: 'light.lamp', areaId: 'living' }, ...scripts.map((entityId) => ({ entityId, areaId: 'living' }))],
      Object.fromEntries([['light.lamp', { state: 'on' }], ...scripts.map((entityId) => [entityId, { state: 'off' }])]),
    );
    const kinds = result.widgets.map((widget) => widget.kind);
    expect(kinds[0]).toBe('light');
    expect(kinds.filter((kind) => kind === 'action')).toHaveLength(MAX_ACTION_CARDS_PER_ROOM);
  });

  it('still leaves out configuration entities of any new kind', () => {
    const result = run(
      [],
      [
        { entityId: 'select.dashboard_theme', areaId: 'living', entityCategory: 'config' },
        { entityId: 'number.screen_brightness', areaId: 'living', entityCategory: 'config' },
      ],
      { 'select.dashboard_theme': { state: 'dark' }, 'number.screen_brightness': { state: '80' } },
    );
    expect(result.widgets).toHaveLength(0);
    expect(result.emptyAreaNames).toEqual(['Living']);
  });
});
