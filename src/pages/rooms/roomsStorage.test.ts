import { describe, expect, it } from 'vitest';
import { parseCustomRooms, parseHiddenRoomEntitiesByRoom } from './roomsStorage';

describe('parseCustomRooms', () => {
  it('keeps the rooms with an id and a name, under the custom prefix', () => {
    expect(
      parseCustomRooms(JSON.stringify([
        { id: 'office', name: '  Home   office ', createdAt: 5 },
        { id: 'custom:attic', name: 'Attic', createdAt: 7 },
        { id: '', name: 'No id' },
        { id: 'nameless' },
        'not a room',
      ])),
    ).toEqual([
      { id: 'custom:office', name: 'Home office', createdAt: 5 },
      { id: 'custom:attic', name: 'Attic', createdAt: 7 },
    ]);
  });

  it('reads a damaged or missing value as no rooms', () => {
    expect(parseCustomRooms(null)).toEqual([]);
    expect(parseCustomRooms('{')).toEqual([]);
    expect(parseCustomRooms('{"id":"office"}')).toEqual([]);
  });
});

describe('parseHiddenRoomEntitiesByRoom', () => {
  it('keeps each room’s hidden entities once, and leaves out rooms with none', () => {
    expect(
      parseHiddenRoomEntitiesByRoom(JSON.stringify({
        ' kitchen ': ['light.a', 'light.a', ' light.b ', 4],
        office: [],
        hall: 'light.c',
      })),
    ).toEqual({ kitchen: ['light.a', 'light.b'] });
  });

  it('reads a damaged or missing value as nothing hidden', () => {
    expect(parseHiddenRoomEntitiesByRoom(null)).toEqual({});
    expect(parseHiddenRoomEntitiesByRoom('[]')).toEqual({});
    expect(parseHiddenRoomEntitiesByRoom('nope')).toEqual({});
  });
});
