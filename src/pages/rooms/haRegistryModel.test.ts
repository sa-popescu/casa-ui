import { describe, expect, it } from 'vitest';
import { buildRegistrySnapshot, parseHaAreaEntry, parseHaFloorEntry, parseHaFloorList } from './haRegistryModel';

describe('buildRegistrySnapshot', () => {
  it('puts an entity in its own area, or in its device’s when it has none', () => {
    const snapshot = buildRegistrySnapshot(
      {
        entities: [
          { entity_id: 'light.desk', area_id: 'office', device_id: 'lamp' },
          { entity_id: 'sensor.lamp_power', device_id: 'lamp' },
          { entity_id: 'switch.loose' },
        ],
      },
      { devices: [{ id: 'lamp', area_id: 'living', name: 'Lamp' }] },
    );
    expect(snapshot.entityAreaByEntityId).toEqual({ 'light.desk': 'office', 'sensor.lamp_power': 'living' });
    expect(snapshot.registryEntities.map((entry) => entry.entityId)).toEqual([
      'light.desk',
      'sensor.lamp_power',
      'switch.loose',
    ]);
  });

  it('reads the lists from an answer wrapped in `result`, and names a device by what the user called it first', () => {
    const snapshot = buildRegistrySnapshot(
      { result: { entities: [{ entity_id: ' light.a ' }] } },
      [{ device_id: 'd1', name: 'Factory name', name_by_user: 'Mine', model: 'M1' }, { name: 'no id' }],
    );
    expect(snapshot.registryEntities[0]).toMatchObject({ entityId: 'light.a', deviceId: null, areaId: null });
    expect(snapshot.registryDevices).toEqual([
      { id: 'd1', areaId: null, name: 'Mine', nameByUser: 'Mine', manufacturer: null, model: 'M1' },
    ]);
  });

  it('reads nothing from an answer of another shape', () => {
    expect(buildRegistrySnapshot(null, 'devices')).toEqual({
      entityAreaByEntityId: {},
      registryEntities: [],
      registryDevices: [],
    });
  });
});

describe('area and floor answers', () => {
  it('keeps the details an area was created with and clears the empty ones', () => {
    expect(
      parseHaAreaEntry({
        area_id: 'studio',
        name: ' Studio ',
        aliases: ['Office', '', 3],
        floor_id: '',
        icon: 'mdi:desk',
        picture: '',
        temperature_entity_id: 'sensor.studio_temperature',
      }),
    ).toEqual({
      area_id: 'studio',
      name: 'Studio',
      aliases: ['Office'],
      floor_id: null,
      humidity_entity_id: null,
      icon: 'mdi:desk',
      temperature_entity_id: 'sensor.studio_temperature',
    });
    expect(parseHaAreaEntry({ area_id: 'nameless' })).toBeNull();
  });

  it('reads a floor list and a single floor the same way', () => {
    const floor = { floor_id: 'ground', name: 'Ground', aliases: ['Down'], level: 0 };
    expect(parseHaFloorList([floor, { floor_id: '', name: 'Nowhere' }])).toEqual([
      { floor_id: 'ground', name: 'Ground', aliases: ['Down'], level: 0, icon: null },
    ]);
    expect(parseHaFloorEntry(floor)).toEqual({ floor_id: 'ground', name: 'Ground', aliases: ['Down'], level: 0, icon: null });
    expect(parseHaFloorList({ floors: [floor] })).toEqual([]);
  });
});
