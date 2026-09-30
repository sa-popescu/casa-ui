import { describe, expect, it } from 'vitest';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';
import { findRelatedEntities, indexEntityRegistry } from './relatedEntities';

const registry = [
  { entityId: 'climate.ac', deviceId: 'ac' },
  { entityId: 'switch.ac_panel_light', deviceId: 'ac', name: 'Panel light' },
  { entityId: 'sensor.ac_power', deviceId: 'ac', name: 'Power' },
  { entityId: 'switch.other', deviceId: 'other' },
  { entityId: 'sensor.loose' },
] as HaEntityRegistryEntry[];

const states: MockEntityStateMap = {
  'climate.ac': { state: 'cool' },
  'switch.ac_panel_light': { state: 'on' },
  'sensor.ac_power': { state: '310', numericValue: 310, rawAttributes: { unit_of_measurement: 'W' } },
  'switch.other': { state: 'off' },
};

describe('the registry index', () => {
  it('is built once per registry list and groups entities by device', () => {
    const index = indexEntityRegistry(registry);
    expect(indexEntityRegistry(registry)).toBe(index);
    expect(index.byDeviceId.get('ac')?.map((entry) => entry.entityId)).toEqual(['climate.ac', 'switch.ac_panel_light', 'sensor.ac_power']);
    expect(index.byEntityId.get('sensor.loose')?.deviceId).toBeUndefined();

    // A new list from Home Assistant gets its own index.
    expect(indexEntityRegistry([...registry])).not.toBe(index);
  });

  it('finds the same siblings as before, only faster', () => {
    const related = findRelatedEntities({
      entityId: 'climate.ac',
      entityRegistry: registry,
      deviceRegistry: [{ id: 'ac', name: 'GreeAC' }] as never,
      states,
      format: (value) => String(value),
    });
    expect(related.toggles.map((toggle) => toggle.entityId)).toEqual(['switch.ac_panel_light']);
    expect(related.readings.map((reading) => reading.entityId)).toEqual(['sensor.ac_power']);
  });
});
