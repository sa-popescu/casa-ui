import { describe, expect, it } from 'vitest';
import type { HaArea } from '../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from './haRegistryPresentation';
import {
  generateDashboardPlan,
  isGeneratedSectionId,
  type DashboardGeneratorInput,
  type DashboardGeneratorPlan,
} from './dashboardGenerator';

/**
 * A slice of the real installation: the bedroom with the ceiling fan and the
 * baby camera, the hallway with the entrance camera, and one light in the
 * cellar of the second home.
 */
const AREAS: HaArea[] = [
  { area_id: 'dormitor', name: 'Dormitor', floor_id: 'acasa_soseaua_salaj_261' },
  { area_id: 'hol_intrare', name: 'Hol intrare', floor_id: 'acasa_soseaua_salaj_261' },
  { area_id: 'beci', name: 'Beci', floor_id: 'razmiresti_beci' },
];

const DEVICES: HaDeviceRegistryEntry[] = [
  { id: 'dev_fan', name: 'Ceiling fan', areaId: 'dormitor' },
  { id: 'dev_bebe', name: 'TapoBebe', areaId: 'dormitor' },
  { id: 'dev_entrance', name: 'Tapo-Entrance', areaId: 'hol_intrare' },
];

const ENTITIES: HaEntityRegistryEntry[] = [
  { entityId: 'fan.ceiling_fan', deviceId: 'dev_fan' },
  { entityId: 'light.ceiling_fan', deviceId: 'dev_fan', name: 'Lumină ventilator' },
  { entityId: 'select.ceiling_fan_temporizator', deviceId: 'dev_fan', entityCategory: 'config' },
  { entityId: 'camera.tapobebe_hd', deviceId: 'dev_bebe' },
  { entityId: 'switch.tapobebe_privacy', deviceId: 'dev_bebe' },
  { entityId: 'sensor.tapobebe_temperature', deviceId: 'dev_bebe', deviceClass: 'temperature' },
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
  'camera.tapobebe_hd': { state: 'unavailable' },
  'switch.tapobebe_privacy': { state: 'off' },
  'sensor.tapobebe_temperature': { state: 'unavailable' },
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
    expect(placed).not.toContain('camera.tapobebe_hd');
    expect(placed).not.toContain('sensor.tapobebe_temperature');
    // The camera is what the device is for, even while it is offline.
    expect(placed).not.toContain('switch.tapobebe_privacy');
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

  it('records the live state a card was generated with', () => {
    const lamp = plan().widgets.find((entry) => entry.entityId === 'light.ceiling_fan');
    expect(lamp?.isOn).toBe(true);
    expect(lamp?.status).toBe('on');
  });
});
