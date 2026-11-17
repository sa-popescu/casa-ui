import { describe, expect, it } from 'vitest';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { isNewerApplianceDocument, parseApplianceSettings, serializeApplianceSettings } from '../profiles/applianceSettings';
import { applianceAttention, discoverAppliances, isApplianceActive, slotEntity } from './applianceModel';

// A house like the one Casa UI was built for, trimmed to what the rules read.
const devices: HaDeviceRegistryEntry[] = [
  { id: 'ac', name: 'GreeAC', manufacturer: 'Gree', areaId: 'sufragerie' },
  { id: 'tv', name: 'Sony KD-55XE8577', manufacturer: 'Sony', model: 'KD-55XE8577', areaId: 'sufragerie' },
  { id: 'androidtv', name: 'SonyBravia', manufacturer: 'Sony', model: 'BRAVIA 4K GB (Android TV)', areaId: 'sufragerie' },
  { id: 'litter', name: 'Litiera Akos', manufacturer: 'iHunt', model: 'Smart Cat Litter', areaId: 'debara' },
  { id: 'feeder', name: 'Cat Feeder', manufacturer: 'Meowmatic', areaId: 'sufragerie' },
  { id: 'feeder-empty', name: 'Cat Feeder', manufacturer: 'Tuya', model: 'Pet Feeder with Camera' },
  { id: 'fridge', name: 'Refrigerator', manufacturer: 'LGE', model: '2GLRETRECF__F (DEVICE_REFRIGERATOR)', areaId: 'bucatarie' },
  { id: 'plug', name: 'Socket - OzonePurifier', manufacturer: 'TP-Link', model: 'P115', areaId: 'debara' },
  { id: 'fan', name: 'Ceiling fan', manufacturer: 'Immax', model: 'NEO LITE VENTO Smart', areaId: 'dormitor' },
  { id: 'humidifier', name: 'LV600S', manufacturer: 'VeSync', areaId: 'dormitor' },
  { id: 'tablet', name: 'Casa UI Lenovo', manufacturer: 'Casa UI', areaId: 'bucatarie' },
  { id: 'bulb', name: 'Ikea tradfri bulb 01', manufacturer: 'IKEA of Sweden' },
  { id: 'camera', name: 'TapoDormitor', manufacturer: 'TP-Link', model: 'C110' },
  { id: 'service', name: 'Watchman', entryType: 'service' },
];

function entity(entityId: string, deviceId: string, patch: Partial<HaEntityRegistryEntry> = {}): HaEntityRegistryEntry {
  return { entityId, deviceId, platform: 'tuya_local', ...patch };
}

const entities: HaEntityRegistryEntry[] = [
  entity('climate.acgree', 'ac', { platform: 'gree' }),
  entity('switch.greeac_x_fan', 'ac', { platform: 'gree', originalName: 'X-Fan' }),
  entity('switch.greeac_somn', 'ac', { platform: 'gree', originalName: 'Somn', disabledBy: 'user' }),
  entity('button.sony_kd_55xe8577_restart', 'tv', { platform: 'braviatv', entityCategory: 'config', originalName: 'Restart', deviceClass: 'restart' }),
  entity('media_player.sony_kd_55xe8577', 'tv', { platform: 'braviatv', hiddenBy: 'user' }),
  entity('remote.sony_kd_55xe8577', 'tv', { platform: 'braviatv' }),
  entity('media_player.sonybravia', 'androidtv', { platform: 'androidtv', hiddenBy: 'user' }),
  entity('remote.sonybravia', 'androidtv', { platform: 'androidtv', disabledBy: 'user' }),
  entity('button.debara_litiera_akos_clean', 'litter', { originalName: 'Clean' }),
  entity('switch.debara_litiera_akos_induction_cleaning', 'litter', { originalName: 'Induction cleaning', entityCategory: 'config' }),
  entity('binary_sensor.debara_litiera_akos_problema', 'litter', { originalName: 'Problemă', deviceClass: 'problem', entityCategory: 'diagnostic' }),
  entity('number.cat_feeder_feed', 'feeder', { originalName: 'Hrănire manuală' }),
  entity('sensor.pet_feeder_stare', 'feeder', { originalName: 'Stare', entityCategory: 'diagnostic' }),
  entity('number.refrigerator_fridge_temperature', 'fridge', { platform: 'lg_thinq', originalName: 'fridge temperature' }),
  entity('binary_sensor.refrigerator_door', 'fridge', { platform: 'lg_thinq', originalName: 'Ușă', deviceClass: 'door' }),
  entity('switch.socket_ozonepurifier', 'plug', { platform: 'tplink', disabledBy: 'user' }),
  entity('sensor.socket_ozonepurifier_current_consumption', 'plug', { platform: 'tplink', deviceClass: 'power' }),
  entity('switch.socket_ozonepurifier_led', 'plug', { platform: 'tplink', entityCategory: 'config', originalName: 'LED' }),
  entity('fan.ceiling_fan', 'fan', { name: 'Ventilator tavan' }),
  entity('light.ceiling_fan', 'fan', { name: 'Lumină ventilator' }),
  entity('humidifier.lv600s', 'humidifier', { platform: 'vesync', name: 'Umidificator' }),
  entity('binary_sensor.lv600s_low_water', 'humidifier', { platform: 'vesync', originalName: 'Low water', deviceClass: 'problem' }),
  entity('media_player.casa_ui_lenovo', 'tablet', { platform: 'casaui' }),
  entity('light.ikea_tradfri_bulb_01', 'bulb', { platform: 'zha' }),
  entity('number.ikea_tradfri_bulb_01_on_level', 'bulb', { platform: 'zha', entityCategory: 'config' }),
  entity('camera.tapo_entrance_hd_stream', 'camera', { platform: 'tapo_control' }),
  entity('switch.tapo_privacy', 'camera', { platform: 'tapo_control' }),
  entity('button.watchman_report', 'service', { platform: 'watchman' }),
];

function state(value: string, attributes: Record<string, unknown> = {}) {
  return { state: value, rawAttributes: attributes };
}

const states: HaEntityStateMap = {
  'climate.acgree': state('cool', { friendly_name: 'ACGree', current_temperature: 24, temperature: 25 }),
  'switch.greeac_x_fan': state('off', { friendly_name: 'GreeAC X-Fan' }),
  'button.sony_kd_55xe8577_restart': state('2026-08-15T18:19:58+00:00'),
  'media_player.sony_kd_55xe8577': state('off', { device_class: 'tv' }),
  'remote.sony_kd_55xe8577': state('off'),
  'media_player.sonybravia': state('off', { device_class: 'tv' }),
  'media_player.televizor_sufragerie': state('on', { device_class: 'tv', friendly_name: 'Televizor sufragerie', source: 'YouTube' }),
  'button.debara_litiera_akos_clean': state('2026-10-07T14:08:22+00:00'),
  'switch.debara_litiera_akos_induction_cleaning': state('on'),
  'binary_sensor.debara_litiera_akos_problema': state('off', { device_class: 'problem' }),
  'number.cat_feeder_feed': state('unknown', { min: 1, max: 20 }),
  'sensor.pet_feeder_stare': state('standby'),
  'number.refrigerator_fridge_temperature': state('4'),
  'binary_sensor.refrigerator_door': state('on', { device_class: 'door' }),
  'sensor.socket_ozonepurifier_current_consumption': state('0.0'),
  'switch.socket_ozonepurifier_led': state('on'),
  'fan.ceiling_fan': state('off'),
  'light.ceiling_fan': state('off'),
  'humidifier.lv600s': state('off'),
  'binary_sensor.lv600s_low_water': state('on', { device_class: 'problem' }),
  'media_player.casa_ui_lenovo': state('idle'),
  'light.ikea_tradfri_bulb_01': state('off'),
  'number.ikea_tradfri_bulb_01_on_level': state('255'),
  'camera.tapo_entrance_hd_stream': state('idle'),
  'switch.tapo_privacy': state('off'),
  'button.watchman_report': state('unknown'),
} as unknown as HaEntityStateMap;

describe('discoverAppliances', () => {
  const appliances = discoverAppliances({ entities, devices, states });
  const byId = new Map(appliances.map((appliance) => [appliance.id, appliance] as const));

  it('finds the appliances of the house and nothing else', () => {
    expect(appliances.map((appliance) => [appliance.id, appliance.profile.id])).toEqual([
      ['ac', 'climate'],
      ['tv', 'tv'],
      ['humidifier', 'humidifier'],
      ['fan', 'fan'],
      ['fridge', 'fridge'],
      ['feeder', 'feeder'],
      ['litter', 'litter'],
      ['plug', 'plug'],
    ]);
  });

  it('leaves out the screens, the bulbs, the cameras, services and devices with nothing visible', () => {
    ['tablet', 'bulb', 'camera', 'service', 'androidtv', 'feeder-empty'].forEach((id) => expect(byId.has(id)).toBe(false));
  });

  it('keeps every usable entity, but not the disabled ones', () => {
    const ac = byId.get('ac')!;
    expect(ac.entities.map((entry) => entry.entityId)).toEqual(['climate.acgree', 'switch.greeac_x_fan']);
    expect(ac.entities[1]!.label).toBe('X-Fan');
    expect(ac.primaryEntityId).toBe('climate.acgree');
  });

  it('puts the universal TV player in place of the hidden one', () => {
    const tv = byId.get('tv')!;
    expect(tv.primaryEntityId).toBe('media_player.televizor_sufragerie');
    expect(tv.entities[0]).toMatchObject({ entityId: 'media_player.televizor_sufragerie', label: 'Televizor sufragerie', hidden: false });
    expect(isApplianceActive(tv, states)).toBe(true);
  });

  it('knows a plug whose own switch is disabled has none to offer', () => {
    expect(byId.get('plug')!.primaryEntityId).toBeNull();
  });

  it('says what needs someone: a reported problem, an open fridge door', () => {
    expect(applianceAttention(byId.get('humidifier')!, states)).toEqual(['binary_sensor.lv600s_low_water']);
    expect(applianceAttention(byId.get('fridge')!, states)).toEqual(['binary_sensor.refrigerator_door']);
    expect(applianceAttention(byId.get('litter')!, states)).toEqual([]);
  });

  it('flags an appliance Home Assistant cannot reach', () => {
    const offline = { ...states, 'climate.acgree': state('unavailable') } as unknown as HaEntityStateMap;
    expect(applianceAttention(byId.get('ac')!, offline)).toEqual(['climate.acgree']);
  });

  it("finds the profile's parts by the integration name or by the entity id", () => {
    const litter = byId.get('litter')!;
    expect(slotEntity(litter, 'clean')?.entityId).toBe('button.debara_litiera_akos_clean');
    expect(slotEntity(litter, 'autoClean')?.entityId).toBe('switch.debara_litiera_akos_induction_cleaning');
  });
});

describe('the appliance settings', () => {
  it('keeps only well formed device ids, once each', () => {
    expect(parseApplianceSettings({ hidden: ['abc', 'abc', '../x', 3, 'def_1'] }).hidden).toEqual(['abc', 'def_1']);
    expect(parseApplianceSettings(null).hidden).toEqual([]);
  });

  it('reads the earlier versions as they are and writes the fifth', () => {
    const settings = parseApplianceSettings({ version: 1, hidden: ['abc'] });
    expect(settings).toEqual({ hidden: ['abc'], profiles: {}, devices: {}, rules: {} });
    expect(parseApplianceSettings({ version: 2, hidden: ['abc'] })).toEqual(settings);
    expect(parseApplianceSettings({ version: 3, hidden: ['abc'] })).toEqual(settings);
    expect(parseApplianceSettings({ version: 4, hidden: ['abc'] })).toEqual(settings);
    expect(serializeApplianceSettings(settings)).toEqual({ version: 5, hidden: ['abc'], profiles: {}, devices: {}, rules: {} });
  });

  // The actions came with version 3, the household's status lines with
  // version 4 and the consumables with version 5: a build that knows version
  // 4 at most takes a version 5 document as newer and leaves it alone, as this
  // one does with version 6.
  it('never writes back a document of a later version than its own', () => {
    expect(isNewerApplianceDocument({ version: 5 })).toBe(false);
    expect(isNewerApplianceDocument({ version: 6 })).toBe(true);
  });
});
