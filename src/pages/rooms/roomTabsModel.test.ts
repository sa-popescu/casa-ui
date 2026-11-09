import { describe, expect, it } from 'vitest';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { RoomTab } from './roomsTypes';
import { applyLocalRegistryEdits, countAllFloorsRooms, countRoomsByFloor, selectRoomTabsForFloor } from './roomTabsModel';

const AREAS: HaArea[] = [
  { area_id: 'kitchen', name: 'Kitchen', floor_id: 'home_ground' },
  { area_id: 'bedroom', name: 'Bedroom', floor_id: 'home_first' },
  { area_id: 'cabin_room', name: 'Cabin room', floor_id: 'cabin_ground' },
  { area_id: 'garden', name: 'Garden', floor_id: null },
];
const TABS: RoomTab[] = [
  ...AREAS.map((area): RoomTab => ({ id: area.area_id, name: area.name, source: 'ha' })),
  { id: 'custom:office', name: 'Office', source: 'custom' },
];
const HOME_FLOORS = new Set(['home_ground', 'home_first']);

describe('applyLocalRegistryEdits', () => {
  it('lays this session’s edits over the registry until it reports them', () => {
    const edited = applyLocalRegistryEdits(
      AREAS.slice(0, 2),
      [{ area_id: 'kitchen', name: 'Big kitchen' }, { area_id: 'studio', name: 'Studio' }, { area_id: 'gone', name: 'Gone' }],
      ['bedroom', 'gone'],
      (area) => area.area_id,
    );
    expect(edited.map((area) => area.name)).toEqual(['Big kitchen', 'Studio']);
  });
});

describe('selectRoomTabsForFloor', () => {
  it('shows every room for all floors of a single property', () => {
    expect(
      selectRoomTabsForFloor({
        allRoomTabs: TABS,
        areas: AREAS,
        selectedFloorId: 'all',
        hasMultipleProperties: false,
        propertyFloorIds: new Set(),
      }),
    ).toBe(TABS);
  });

  it('keeps all floors to this property, with the floorless and the browser’s rooms', () => {
    const tabs = selectRoomTabsForFloor({
      allRoomTabs: TABS,
      areas: AREAS,
      selectedFloorId: 'all',
      hasMultipleProperties: true,
      propertyFloorIds: HOME_FLOORS,
    });
    expect(tabs.map((tab) => tab.id)).toEqual(['kitchen', 'bedroom', 'garden', 'custom:office']);
    expect(
      countAllFloorsRooms({
        allRoomTabs: TABS,
        areaById: new Map(AREAS.map((area) => [area.area_id, area])),
        hasMultipleProperties: true,
        propertyFloorIds: HOME_FLOORS,
      }),
    ).toBe(tabs.length);
  });

  it('shows only the Home Assistant rooms of the floor chosen', () => {
    const tabs = selectRoomTabsForFloor({
      allRoomTabs: TABS,
      areas: AREAS,
      selectedFloorId: 'home_first',
      hasMultipleProperties: true,
      propertyFloorIds: HOME_FLOORS,
    });
    expect(tabs.map((tab) => tab.id)).toEqual(['bedroom']);
  });
});

describe('countRoomsByFloor', () => {
  it('counts the areas of each floor and skips the floorless', () => {
    expect(countRoomsByFloor(AREAS)).toEqual({ home_ground: 1, home_first: 1, cabin_ground: 1 });
  });
});
