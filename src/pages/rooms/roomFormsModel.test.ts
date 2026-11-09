import { describe, expect, it } from 'vitest';
import {
  buildAreaCreatePayload,
  buildAreaUpdatePayload,
  buildFloorCreatePayload,
  buildFloorUpdatePayload,
  EMPTY_AREA_CREATION_DRAFT,
  EMPTY_FLOOR_DRAFT,
} from './roomFormsModel';

const DRAFT = {
  floorId: ' ground ',
  icon: '',
  aliases: 'Lounge; lounge, Salon\nLounge',
  picture: '  ',
  temperatureEntityId: 'sensor.living_temperature',
  humidityEntityId: '',
};

describe('area payloads', () => {
  it('creates an area with only the details the form filled in', () => {
    expect(buildAreaCreatePayload('Living room', DRAFT)).toEqual({
      type: 'config/area_registry/create',
      name: 'Living room',
      floor_id: 'ground',
      aliases: ['Lounge', 'lounge', 'Salon'],
      temperature_entity_id: 'sensor.living_temperature',
    });
    expect(buildAreaCreatePayload('Hall', EMPTY_AREA_CREATION_DRAFT)).toEqual({
      type: 'config/area_registry/create',
      name: 'Hall',
    });
  });

  it('sends every detail of an edited area, so an emptied field clears it', () => {
    expect(buildAreaUpdatePayload('living', 'Living room', DRAFT)).toEqual({
      type: 'config/area_registry/update',
      area_id: 'living',
      name: 'Living room',
      floor_id: 'ground',
      icon: null,
      aliases: ['Lounge', 'lounge', 'Salon'],
      picture: null,
      temperature_entity_id: 'sensor.living_temperature',
      humidity_entity_id: null,
    });
  });
});

describe('floor payloads', () => {
  it('creates a floor without the aliases and level left empty', () => {
    expect(buildFloorCreatePayload('Attic', EMPTY_FLOOR_DRAFT, null)).toEqual({
      type: 'config/floor_registry/create',
      name: 'Attic',
    });
    expect(buildFloorCreatePayload('Attic', { ...EMPTY_FLOOR_DRAFT, aliases: 'Loft' }, 2)).toEqual({
      type: 'config/floor_registry/create',
      name: 'Attic',
      aliases: ['Loft'],
      level: 2,
    });
  });

  it('updates a floor with its aliases and level, empty ones included', () => {
    expect(buildFloorUpdatePayload('attic', 'Attic', EMPTY_FLOOR_DRAFT, null)).toEqual({
      type: 'config/floor_registry/update',
      floor_id: 'attic',
      name: 'Attic',
      aliases: [],
      level: null,
    });
  });
});
