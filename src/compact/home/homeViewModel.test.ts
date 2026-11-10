import { describe, expect, it } from 'vitest';
import { at } from '../../test/must';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type { HaArea } from '../../services/haAreas';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/generator/generatedSections';
import { buildHomeView } from './homeViewModel';
import type { Translate } from './tileModel';

// Keys come back as they are, so the tests read which copy was chosen.
const t: Translate = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
const format = (value: number) => String(value);

function widget(id: string, kind: Widget['kind'], entityId: string, extra: Partial<Widget> = {}): Widget {
  return {
    id,
    kind,
    title: id,
    entityId,
    status: '',
    isOn: false,
    layout: { i: id, x: 0, y: 0, w: 1, h: 1 },
    ...extra,
  };
}

function section(id: string, y: number, title?: string): DashboardSection {
  return { id, kind: 'stack-grid', title, layout: { i: id, x: 0, y, w: 12, h: 4 } } as DashboardSection;
}

const kitchen = `${GENERATED_SECTION_ID_PREFIX}kitchen`;
const bedroom = `${GENERATED_SECTION_ID_PREFIX}bedroom`;

const areas: HaArea[] = [
  { area_id: 'kitchen', name: 'Kitchen' },
  { area_id: 'bedroom', name: 'Bedroom', temperature_entity_id: 'sensor.bedroom_temperature' },
];

const states: HaEntityStateMap = {
  'light.kitchen': { state: 'on', brightness: 60 },
  'switch.kettle': { state: 'off' },
  'climate.bedroom': { state: 'heat', rawAttributes: { temperature: 21, current_temperature: 20.5 } },
  'sensor.bedroom_temperature': { state: '20.4', numericValue: 20.4 },
  'sensor.bedroom_humidity': { state: '48', numericValue: 48, rawAttributes: { device_class: 'humidity' } },
  'light.hall': { state: 'unavailable' },
  'person.ana': { state: 'home' },
  'person.dan': { state: 'not_home' },
  'weather.home': { state: 'cloudy', rawAttributes: { temperature: 14 } },
};

describe('buildHomeView', () => {
  const view = buildHomeView({
    sections: [section(bedroom, 5), section(kitchen, 0)],
    widgets: [
      widget('light.kitchen', 'light', 'light.kitchen', { parentSectionId: kitchen, isFavorite: true }),
      widget('switch.kettle', 'switch', 'switch.kettle', { parentSectionId: kitchen, layout: { i: 'k', x: 1, y: 0, w: 1, h: 1 } }),
      widget('climate.bedroom', 'climate', 'climate.bedroom', { parentSectionId: bedroom }),
      widget('sensor.bedroom_humidity', 'sensor', 'sensor.bedroom_humidity', { parentSectionId: bedroom }),
      widget('light.hall', 'light', 'light.hall'),
    ],
    states,
    areas,
    t,
    format,
  });

  it('keeps the rooms in their saved order, named after their area', () => {
    expect(view.groups.map((group) => group.title)).toEqual(['Kitchen', 'Bedroom', 'compact.home.otherDevices']);
    expect(at(view.groups, 0).areaId).toBe('kitchen');
    expect(at(view.groups, 0).tiles.map((tile) => tile.widget.id)).toEqual(['light.kitchen', 'switch.kettle']);
  });

  it('moves temperature and humidity to the room header instead of a tile each', () => {
    const bedroomGroup = at(view.groups, 1);
    expect(bedroomGroup.readings).toEqual(['20.4°', '48%']);
    expect(bedroomGroup.tiles.map((tile) => tile.widget.id)).toEqual(['climate.bedroom']);
    expect(view.indoor).toEqual({ temperature: '20.4°', humidity: '48%' });
  });

  it('makes climate wide by default and lets the user override it', () => {
    expect(at(at(view.groups, 1).tiles, 0).wide).toBe(true);
    const narrow = buildHomeView({
      sections: [section(bedroom, 0)],
      widgets: [widget('climate.bedroom', 'climate', 'climate.bedroom', { parentSectionId: bedroom, compactWide: false })],
      states,
      areas,
      t,
      format,
    });
    expect(at(at(narrow.groups, 0).tiles, 0).wide).toBe(false);
  });

  it('lists pinned devices, what is on now, and what is unavailable', () => {
    expect(view.pinned.map((tile) => tile.widget.id)).toEqual(['light.kitchen']);
    expect(view.onNow.map((tile) => tile.widget.id)).toEqual(['light.kitchen', 'climate.bedroom']);
    expect(at(view.groups, 2).unavailableCount).toBe(1);
  });

  it('leaves out the cards of entities Home Assistant hides', () => {
    const hidden = buildHomeView({
      sections: [section(kitchen, 0)],
      widgets: [
        widget('light.kitchen', 'light', 'light.kitchen', { parentSectionId: kitchen }),
        widget('switch.kettle', 'switch', 'switch.kettle', { parentSectionId: kitchen }),
      ],
      states,
      areas,
      t,
      format,
      hiddenEntityIds: new Set(['switch.kettle']),
    });
    expect(at(hidden.groups, 0).tiles.map((tile) => tile.widget.id)).toEqual(['light.kitchen']);
  });

  it('counts people at home and picks a weather entity for the status chips', () => {
    expect(view.people).toEqual({ home: 1, total: 2 });
    expect(view.weatherEntityId).toBe('weather.home');
  });
});
