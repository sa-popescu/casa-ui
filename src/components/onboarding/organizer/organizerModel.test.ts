import { describe, expect, it } from 'vitest';
import {
  changedEntity,
  changedFloor,
  changedRoom,
  collectOrganizerChanges,
  entityRegistryMessage,
  filterEntityDrafts,
  findInvalidDraftStep,
  floorRegistryMessage,
  parseDeviceAreas,
  parseEntities,
  parseFloors,
  parseLevel,
  parseRooms,
  roomRegistryMessage,
  type EntityDraft,
  type FloorDraft,
  type RoomDraft,
} from './organizerModel';

const floor = (patch: Partial<FloorDraft> = {}): FloorDraft => ({
  key: 'ground',
  floorId: 'ground',
  name: 'Ground',
  level: '0',
  originalName: 'Ground',
  originalLevel: 0,
  isNew: false,
  ...patch,
});

const room = (patch: Partial<RoomDraft> = {}): RoomDraft => ({
  key: 'kitchen',
  areaId: 'kitchen',
  name: 'Kitchen',
  floorKey: 'ground',
  originalName: 'Kitchen',
  originalFloorId: 'ground',
  isNew: false,
  ...patch,
});

const entity = (patch: Partial<EntityDraft> = {}): EntityDraft => ({
  entityId: 'light.kitchen',
  name: 'Kitchen light',
  areaKey: 'kitchen',
  originalName: 'Kitchen light',
  originalAreaId: 'kitchen',
  ...patch,
});

describe('reading the registries', () => {
  it('keeps the floors and rooms with an id and a name', () => {
    expect(parseFloors([{ floor_id: ' ground ', name: 'Ground', level: 0 }, { floor_id: 'attic', level: 2 }, 'x'])).toEqual([
      floor({ level: '0' }),
    ]);
    expect(parseFloors([{ floor_id: 'up', name: 'Up', level: Number.NaN }])[0]).toMatchObject({ level: '', originalLevel: null });
    expect(parseRooms([{ area_id: 'kitchen', name: 'Kitchen', floor_id: null }, { name: 'No id' }])).toEqual([
      room({ floorKey: '', originalFloorId: '' }),
    ]);
    expect(parseFloors({ floors: [] })).toEqual([]);
  });

  it('puts an entity in its own area, or in its device’s, from the full or the compact lists', () => {
    const deviceAreas = parseDeviceAreas({ devices: [{ id: 'd1', area_id: 'kitchen' }, { di: 'd2', ai: 'hall' }, { id: 'd3' }] });
    expect([...deviceAreas]).toEqual([['d1', 'kitchen'], ['d2', 'hall']]);
    const entities = parseEntities(
      [
        { entity_id: 'light.kitchen', device_id: 'd1', original_name: 'Ceiling' },
        { ei: 'sensor.hall_motion', di: 'd2', ai: 'office' },
        { ei: 'switch.coffee_maker' },
        { name: 'no id' },
      ],
      deviceAreas,
    );
    expect(entities.map(({ entityId, name, areaKey, deviceId }) => ({ entityId, name, areaKey, deviceId }))).toEqual([
      { entityId: 'light.kitchen', name: 'Ceiling', areaKey: 'kitchen', deviceId: 'd1' },
      { entityId: 'sensor.hall_motion', name: 'Hall Motion', areaKey: 'office', deviceId: 'd2' },
      { entityId: 'switch.coffee_maker', name: 'Coffee Maker', areaKey: '', deviceId: undefined },
    ]);
  });
});

describe('what changed', () => {
  it('reads a level as none, a whole number or nothing valid', () => {
    expect(parseLevel(' ')).toBeNull();
    expect(parseLevel('-1')).toBe(-1);
    expect(parseLevel('1.5')).toBeUndefined();
    expect(parseLevel('1-')).toBeUndefined();
  });

  it('compares each draft with what was read', () => {
    expect(changedFloor(floor())).toBe(false);
    expect(changedFloor(floor({ name: ' Ground ' }))).toBe(false);
    expect(changedFloor(floor({ level: '1' }))).toBe(true);
    expect(changedFloor(floor({ isNew: true }))).toBe(true);
    expect(changedRoom(room({ floorKey: '' }))).toBe(true);
    expect(changedEntity(entity({ name: 'Ceiling' }))).toBe(true);
    expect(changedEntity(entity())).toBe(false);
    expect(collectOrganizerChanges([floor(), floor({ key: 'up', isNew: true })], [room()], [entity({ areaKey: '' })])).toMatchObject({
      changedFloors: [{ key: 'up' }],
      changedRooms: [],
      changedEntities: [{ entityId: 'light.kitchen' }],
      totalChanges: 2,
    });
  });

  it('finds entities by name or id, ignoring case', () => {
    const entities = [entity(), entity({ entityId: 'sensor.door', name: 'Front door' })];
    expect(filterEntityDrafts(entities, '  ')).toBe(entities);
    expect(filterEntityDrafts(entities, 'DOOR').map((draft) => draft.entityId)).toEqual(['sensor.door']);
    expect(filterEntityDrafts(entities, 'light.').map((draft) => draft.entityId)).toEqual(['light.kitchen']);
  });

  it('sends the user to the first tab that cannot be saved', () => {
    expect(findInvalidDraftStep([floor()], [room()])).toBeNull();
    expect(findInvalidDraftStep([floor({ name: ' ' })], [room({ name: '' })])).toBe('floors');
    expect(findInvalidDraftStep([floor({ level: '1.5' })], [room()])).toBe('floors');
    expect(findInvalidDraftStep([floor()], [room({ name: ' ' })])).toBe('rooms');
  });
});

describe('the registry messages that save the drafts', () => {
  it('creates a floor with its level only when it has one, and updates one with its level or none', () => {
    expect(floorRegistryMessage(floor({ key: 'new', floorId: undefined, isNew: true, name: ' Attic ', level: '' }))).toEqual({
      type: 'config/floor_registry/create',
      name: 'Attic',
    });
    expect(floorRegistryMessage(floor({ key: 'new', floorId: undefined, isNew: true, level: '2' }))).toMatchObject({ level: 2 });
    expect(floorRegistryMessage(floor({ level: '' }))).toEqual({
      type: 'config/floor_registry/update',
      floor_id: 'ground',
      name: 'Ground',
      level: null,
    });
  });

  it('puts a room on a floor read or just created, or on none', () => {
    const floorIdByKey = new Map([['ground', 'ground'], ['new-floor-1', 'attic']]);
    expect(roomRegistryMessage(room({ key: 'new', areaId: undefined, isNew: true, name: 'Office', floorKey: 'new-floor-1' }), floorIdByKey)).toEqual({
      type: 'config/area_registry/create',
      name: 'Office',
      floor_id: 'attic',
    });
    expect(roomRegistryMessage(room({ key: 'new', areaId: undefined, isNew: true, floorKey: '' }), floorIdByKey)).toEqual({
      type: 'config/area_registry/create',
      name: 'Kitchen',
    });
    expect(roomRegistryMessage(room({ floorKey: 'unknown' }), floorIdByKey)).toEqual({
      type: 'config/area_registry/update',
      area_id: 'kitchen',
      name: 'Kitchen',
      floor_id: null,
    });
  });

  it('puts an entity in a room just created, an area it names, or none, and clears an empty name', () => {
    const areaIdByKey = new Map([['new-area-1', 'office']]);
    expect(entityRegistryMessage(entity({ areaKey: 'new-area-1', name: ' ' }), areaIdByKey)).toEqual({
      type: 'config/entity_registry/update',
      entity_id: 'light.kitchen',
      name: null,
      area_id: 'office',
    });
    expect(entityRegistryMessage(entity(), areaIdByKey)).toMatchObject({ area_id: 'kitchen', name: 'Kitchen light' });
    expect(entityRegistryMessage(entity({ areaKey: '' }), areaIdByKey)).toMatchObject({ area_id: null });
  });
});
