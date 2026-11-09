import { describe, expect, it } from 'vitest';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../types/ha';
import type { HaRegistryDeviceEntry, HaRegistryEntityEntry } from './haRegistryModel';
import {
  buildSectionDeviceTargets,
  filterTargetsBySearch,
  planRegistryAreaChange,
  selectSectionAddCandidateIds,
  type SectionTargetContext,
} from './sectionDeviceTargetsModel';
import { at } from '../../test/must';

// Returns the key, so the assertions read which message was chosen.
const rt = ((key: string) => key) as RoomsTranslator;

function entity(entityId: string, extra: Partial<HaRegistryEntityEntry> = {}): HaRegistryEntityEntry {
  return {
    entityId,
    deviceId: null,
    areaId: null,
    name: null,
    originalName: null,
    disabledBy: null,
    hiddenBy: null,
    platform: null,
    entityCategory: null,
    ...extra,
  };
}

const STATES: HaEntityStateMap = {
  'switch.plug': { state: 'on', rawAttributes: { friendly_name: 'Plug' } },
  'sensor.plug_power': { state: '12', rawAttributes: { friendly_name: 'Plug power' } },
  'light.lamp': { state: 'off', rawAttributes: { friendly_name: 'Lamp' } },
};
const ENTITIES = [
  entity('switch.plug', { deviceId: 'plug' }),
  entity('sensor.plug_power', { deviceId: 'plug' }),
  entity('light.lamp', { areaId: 'office' }),
];
const DEVICES: HaRegistryDeviceEntry[] = [
  { id: 'plug', areaId: 'kitchen', name: 'Smart plug', nameByUser: null, manufacturer: null, model: null },
];

function context(hidden: string[] = []): SectionTargetContext {
  return {
    haStates: STATES,
    hiddenEntityIds: new Set(hidden),
    registryEntityByEntityId: new Map(ENTITIES.map((entry) => [entry.entityId, entry])),
    registryDeviceById: new Map(DEVICES.map((entry) => [entry.id, entry])),
    entityAreaByEntityId: { 'switch.plug': 'kitchen', 'sensor.plug_power': 'kitchen', 'light.lamp': 'office' },
    rt,
  };
}

describe('buildSectionDeviceTargets', () => {
  it('groups the entities of one device into one target named after the device', () => {
    const targets = buildSectionDeviceTargets(['switch.plug', 'sensor.plug_power', 'light.lamp'], context(['sensor.plug_power']));
    expect(targets.map((target) => target.id)).toEqual(['entity:light.lamp', 'device:plug']);
    const plug = at(targets, 1);
    expect(plug).toMatchObject({ kind: 'device', name: 'Smart plug', areaId: 'kitchen', domains: ['sensor', 'switch'] });
    expect(plug.entities.map((entry) => [entry.entityId, entry.isVisible])).toEqual([
      ['switch.plug', true],
      ['sensor.plug_power', false],
    ]);
    expect(at(targets, 0)).toMatchObject({ kind: 'entity', name: 'Lamp', areaId: 'office' });
  });

  it('finds a target by the room it is in now', () => {
    const targets = buildSectionDeviceTargets(['switch.plug', 'light.lamp'], context());
    expect(filterTargetsBySearch(targets, '  OFF', (target) => target.areaId ?? '').map((target) => target.id)).toEqual([
      'entity:light.lamp',
    ]);
    expect(filterTargetsBySearch(targets, ' ', () => '')).toBe(targets);
  });
});

describe('selectSectionAddCandidateIds', () => {
  it('offers the section’s kind from other rooms, and this room’s only when hidden', () => {
    const entries = [...ENTITIES, entity('switch.config', { entityCategory: 'config' }), entity('switch.no_state')];
    const states = { ...STATES, 'switch.config': { state: 'on' } };
    const options = { haStates: states, sectionId: 'switches', entityAreaByEntityId: context().entityAreaByEntityId };
    expect(selectSectionAddCandidateIds(entries, { ...options, roomId: 'office', hiddenEntityIds: new Set() })).toEqual([
      'switch.plug',
    ]);
    expect(selectSectionAddCandidateIds(entries, { ...options, roomId: 'kitchen', hiddenEntityIds: new Set() })).toEqual([]);
    expect(
      selectSectionAddCandidateIds(entries, { ...options, roomId: 'kitchen', hiddenEntityIds: new Set(['switch.plug']) }),
    ).toEqual(['switch.plug']);
  });
});

describe('planRegistryAreaChange', () => {
  it('moves a device with the entities that follow it, and an entity on its own', () => {
    const targets = buildSectionDeviceTargets(['switch.plug', 'light.lamp'], context());
    const plan = planRegistryAreaChange(targets, ENTITIES);
    expect([...plan.targetDeviceIds]).toEqual(['plug']);
    expect([...plan.directlyUpdatedEntityIds].sort()).toEqual(['light.lamp', 'switch.plug']);
    expect([...plan.affectedEntityIds].sort()).toEqual(['light.lamp', 'sensor.plug_power', 'switch.plug']);
  });
});
