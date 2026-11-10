import { describe, expect, it } from 'vitest';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { discoverAppliances } from '../appliances/applianceModel';

/**
 * What counts as an appliance, and which kind, on devices the test house does
 * not have: what a device has weighs more than what it is called, and a
 * device no profile knows shows when it has a real control.
 */

const devices: HaDeviceRegistryEntry[] = [
  { id: 'fridge-plug', name: 'Smart plug', nameByUser: 'Frigider', manufacturer: 'Tuya' },
  { id: 'relay', name: 'Shelly 1 Mini', nameByUser: 'Boiler', manufacturer: 'Shelly' },
  { id: 'heater', name: 'Water heater', manufacturer: 'Ariston' },
  { id: 'thermometer', name: 'Shelly H&T', manufacturer: 'Shelly' },
  { id: 'speaker', name: 'Sonos One', manufacturer: 'Sonos' },
  { id: 'blind', name: 'Blind', manufacturer: 'Somfy' },
  { id: 'remote', name: 'STYRBAR', manufacturer: 'IKEA of Sweden' },
];

const entities: HaEntityRegistryEntry[] = [
  { entityId: 'switch.frigider', deviceId: 'fridge-plug', platform: 'tuya_local', deviceClass: 'outlet' },
  { entityId: 'sensor.frigider_power', deviceId: 'fridge-plug', platform: 'tuya_local', deviceClass: 'power', entityCategory: 'diagnostic' },
  { entityId: 'switch.boiler', deviceId: 'relay', platform: 'shelly' },
  { entityId: 'sensor.boiler_temperature', deviceId: 'relay', platform: 'shelly', deviceClass: 'temperature' },
  { entityId: 'water_heater.ariston', deviceId: 'heater', platform: 'ariston' },
  { entityId: 'sensor.ht_temperature', deviceId: 'thermometer', platform: 'shelly', deviceClass: 'temperature' },
  { entityId: 'button.ht_reboot', deviceId: 'thermometer', platform: 'shelly', entityCategory: 'config' },
  { entityId: 'media_player.sonos_one', deviceId: 'speaker', platform: 'sonos' },
  { entityId: 'switch.sonos_one_loudness', deviceId: 'speaker', platform: 'sonos', entityCategory: 'config' },
  { entityId: 'cover.blind', deviceId: 'blind', platform: 'somfy' },
  { entityId: 'button.blind_my_position', deviceId: 'blind', platform: 'somfy' },
  { entityId: 'button.styrbar_identify', deviceId: 'remote', platform: 'zha', entityCategory: 'config' },
];

const states = Object.fromEntries(entities.map((entry) => [entry.entityId, { state: 'on', rawAttributes: {} }])) as unknown as HaEntityStateMap;

const appliances = discoverAppliances({ entities, devices, states });
const kinds = Object.fromEntries(appliances.map((appliance) => [appliance.id, appliance.profile.id]));

describe('which devices are appliances, and of which kind', () => {
  it('keeps a plug named after what it feeds a plug', () => {
    expect(kinds['fridge-plug']).toBe('plug');
  });

  it('gives the generic page to a device no profile knows that has a real control', () => {
    expect(kinds.relay).toBe('other');
    expect(kinds.heater).toBe('other');
    const relay = appliances.find((appliance) => appliance.id === 'relay')!;
    expect(relay.primaryEntityId).toBe('switch.boiler');
    expect(relay.slots.readings?.map((entity) => entity.entityId)).toEqual(['sensor.boiler_temperature']);
    expect(appliances.find((appliance) => appliance.id === 'heater')!.primaryEntityId).toBe('water_heater.ariston');
  });

  it('leaves out devices with only sensors or settings, and those with pages of their own', () => {
    ['thermometer', 'speaker', 'blind', 'remote'].forEach((id) => expect(kinds[id]).toBeUndefined());
  });
});
