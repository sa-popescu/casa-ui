import { describe, expect, it } from 'vitest';
import { at, must } from '../../test/must';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/dashboardGenerator';
import { buildHomeView, createHomeTileCache, selectHomeStates } from './homeViewModel';
import { countPeople, describePerson, listPeople } from './peopleModel';
import type { Translate } from './tileModel';

const t: Translate = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
const format = (value: number) => String(value);
const living = `${GENERATED_SECTION_ID_PREFIX}living`;
const sections = [{ id: living, kind: 'stack-grid', title: 'Living', layout: { i: living, x: 0, y: 0, w: 12, h: 4 } }] as DashboardSection[];
const areas: HaArea[] = [{ area_id: 'living', name: 'Living', temperature_entity_id: 'sensor.living_temperature' }];

function widget(id: string, kind: Widget['kind'], entityId: string, x = 0): Widget {
  return { id, kind, title: id, entityId, status: '', isOn: false, parentSectionId: living, layout: { i: id, x, y: 0, w: 1, h: 1 } };
}

const widgets = [
  widget('lamp', 'light', 'light.lamp'),
  widget('tv', 'media', 'media_player.tv', 1),
  widget('speaker', 'media', 'media_player.speaker', 2),
];

describe('On now', () => {
  it('counts a player only while it plays', () => {
    const view = buildHomeView({
      sections,
      widgets,
      areas,
      t,
      format,
      states: {
        'light.lamp': { state: 'off' },
        'media_player.tv': { state: 'paused' },
        'media_player.speaker': { state: 'idle' },
      },
    });
    expect(view.onNow).toEqual([]);

    const playing = buildHomeView({
      sections,
      widgets,
      areas,
      t,
      format,
      states: {
        'light.lamp': { state: 'off' },
        'media_player.tv': { state: 'playing' },
        'media_player.speaker': { state: 'idle' },
      },
    });
    expect(playing.onNow.map((tile) => tile.widget.id)).toEqual(['tv']);
    expect(at(playing.onNow, 0).presentation.isOn).toBe(true);
  });
});

describe('people', () => {
  const states: HaEntityStateMap = {
    'person.ana': { state: 'home', rawAttributes: { friendly_name: 'Ana', device_trackers: ['device_tracker.ana_phone'] } },
    'person.dan': { state: 'not_home', rawAttributes: { friendly_name: 'Dan', device_trackers: ['device_tracker.dan_phone'], source: 'device_tracker.dan_phone' } },
    // The account Home Assistant made for a login: no tracker, no state.
    'person.system': { state: 'unknown', rawAttributes: { friendly_name: 'Supervisor' } },
    'device_tracker.ana_phone': { state: 'home', rawAttributes: { friendly_name: 'Ana phone', battery_level: 64, __last_updated: '2026-09-30T08:00:00Z' } },
    'device_tracker.dan_phone': { state: 'not_home', rawAttributes: { friendly_name: 'Dan phone', __last_updated: '2026-09-30T07:30:00Z' } },
    'sensor.dan_phone_battery_level': { state: '21' },
  };

  it('the chip counts exactly the people the sheet lists', () => {
    const view = buildHomeView({ sections, widgets: [], areas, t, format, states });
    const listed = listPeople(states);
    expect(listed.map((person) => person.name)).toEqual(['Ana', 'Dan']);
    expect(view.people).toEqual({ home: 1, total: 2 });
    expect(view.people).toEqual(countPeople(listed));
  });

  it('describes where a person is, when a tracker last reported and its battery', () => {
    const dan = at(listPeople(states), 1);
    const detail = describePerson(dan, states);
    expect(detail.source?.name).toBe('Dan phone');
    // From the sensor named after the tracker, as the companion app makes it.
    expect(detail.battery).toBe(21);
    expect(detail.lastSeen).toBe(Date.parse('2026-09-30T07:30:00Z'));

    const ana = at(listPeople(states), 0);
    expect(describePerson(ana, states).battery).toBe(64);
  });
});

describe('Home view memoization', () => {
  const states: HaEntityStateMap = {
    'light.lamp': { state: 'on' },
    'media_player.tv': { state: 'off' },
    'media_player.speaker': { state: 'off' },
    'sensor.living_temperature': { state: '21', numericValue: 21 },
    'sensor.power_meter': { state: '120' },
    'person.ana': { state: 'home', rawAttributes: { device_trackers: ['device_tracker.ana'] } },
  };

  it('keeps the previous selection when an update is about an entity Home does not show', () => {
    const first = selectHomeStates(states, widgets, areas);
    expect(Object.keys(first).sort()).toEqual(['light.lamp', 'media_player.speaker', 'media_player.tv', 'person.ana', 'sensor.living_temperature']);

    const unrelated = { ...states, 'sensor.power_meter': { state: '130' } };
    expect(selectHomeStates(unrelated, widgets, areas, first)).toBe(first);

    const lampOff = { ...states, 'light.lamp': { state: 'off' } };
    const next = selectHomeStates(lampOff, widgets, areas, first);
    expect(next).not.toBe(first);
    expect(must(next['light.lamp'], 'light.lamp').state).toBe('off');
  });

  it('reuses the tiles whose entity did not change', () => {
    const cache = createHomeTileCache();
    const first = buildHomeView({ sections, widgets, areas, t, format, states, cache });
    const lampOff = { ...states, 'light.lamp': { state: 'off' } };
    const second = buildHomeView({ sections, widgets, areas, t, format, states: lampOff, cache });

    const firstTiles = at(first.groups, 0).tiles;
    const secondTiles = at(second.groups, 0).tiles;
    const firstLamp = at(firstTiles, 0);
    const firstTv = at(firstTiles, 1);
    const firstSpeaker = at(firstTiles, 2);
    const secondLamp = at(secondTiles, 0);
    const secondTv = at(secondTiles, 1);
    const secondSpeaker = at(secondTiles, 2);
    expect(secondLamp).not.toBe(firstLamp);
    expect(secondLamp.presentation.isOn).toBe(false);
    expect(secondTv).toBe(firstTv);
    expect(secondSpeaker).toBe(firstSpeaker);

    // A new connection state describes every tile again.
    const offline = buildHomeView({ sections, widgets, areas, t, format, states: lampOff, cache, connection: 'offline' });
    expect(at(at(offline.groups, 0).tiles, 1)).not.toBe(secondTv);
  });
});
