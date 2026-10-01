import { describe, expect, it } from 'vitest';
import type { TileTone } from '../../../components/compact';
import { at } from '../../../test/must';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import type { HomeGroup, HomeTile } from '../homeViewModel';
import { buildLightsPanel, createLightsCache, isLightLikeSwitch, lightsPowerCommands } from './lightsModel';

function widget(entityId: string, kind: Widget['kind'], title = ''): Widget {
  return { id: entityId, kind, title, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 } };
}

function tile(entityId: string, kind: Widget['kind'], { on = false, unavailable = false, title = '' } = {}): HomeTile {
  const tone: TileTone = unavailable ? 'unavailable' : on ? 'light' : 'off';
  return {
    widget: widget(entityId, kind, title || entityId),
    presentation: { name: title || entityId, status: on ? 'On' : 'Off', tone, icon: () => null, isOn: on, unavailable, toggle: kind === 'light' ? 'light' : 'switch' } as never,
    wide: false,
  };
}

function group(id: string, title: string, tiles: HomeTile[]): HomeGroup {
  return { id, title, areaId: id, readings: [], tiles, unavailableCount: 0 };
}

describe('isLightLikeSwitch', () => {
  const entity = (attributes: Record<string, unknown>): HaEntityState => ({ state: 'on', rawAttributes: attributes });

  it('takes a switch for a lamp from its icon or its name', () => {
    expect(isLightLikeSwitch(widget('switch.plug_1', 'switch'), entity({ icon: 'mdi:lightbulb' }))).toBe(true);
    expect(isLightLikeSwitch(widget('switch.plug_2', 'switch'), entity({ icon: 'mdi:led-strip-variant' }))).toBe(true);
    expect(isLightLikeSwitch(widget('switch.kitchen_ambient_light', 'switch'), entity({ device_class: 'outlet' }))).toBe(true);
    expect(isLightLikeSwitch(widget('switch.plug_3', 'switch', 'Lumină hol'), entity({}))).toBe(true);
    expect(isLightLikeSwitch(widget('switch.plug_4', 'switch'), entity({ friendly_name: 'Veioză dormitor' }))).toBe(true);
    expect(isLightLikeSwitch(widget('switch.plug_5', 'switch'), entity({ friendly_name: 'Lampada studio' }))).toBe(true);
  });

  it('leaves out plugs for other things and device indicators', () => {
    expect(isLightLikeSwitch(widget('switch.kettle', 'switch'), entity({ device_class: 'outlet', friendly_name: 'Kettle' }))).toBe(false);
    expect(isLightLikeSwitch(widget('switch.litiera_akos_socket_1', 'switch'), entity({ friendly_name: 'Litiera Ákos' }))).toBe(false);
    expect(isLightLikeSwitch(widget('switch.purifier_led', 'switch'), entity({ friendly_name: 'Socket - OzonePurifier LED' }))).toBe(false);
    expect(isLightLikeSwitch(widget('switch.spotify_mode', 'switch'), entity({ friendly_name: 'Spotify mode' }))).toBe(false);
    expect(isLightLikeSwitch(widget('light.lamp', 'light'), entity({ icon: 'mdi:lightbulb' }))).toBe(false);
  });
});

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const format = (value: number) => String(value);
const base = { t: t as never, format, noRoomTitle: 'No room', locale: 'en' };

describe('buildLightsPanel from Home’s cards (no registry yet)', () => {
  const states: HaEntityStateMap = {
    'light.kitchen': { state: 'on', brightness: 80 },
    'switch.kitchen_ambient_light': { state: 'on', rawAttributes: { device_class: 'outlet' } },
    'switch.kettle': { state: 'on', rawAttributes: { device_class: 'outlet' } },
    'light.hall_1': { state: 'off' },
    'light.hall_2': { state: 'unavailable' },
    'light.not_on_home': { state: 'on' },
    'climate.ac': { state: 'cool' },
  };
  const groups = [
    group('kitchen', 'Kitchen', [
      tile('light.kitchen', 'light', { on: true }),
      tile('switch.kitchen_ambient_light', 'switch', { on: true }),
      tile('switch.kettle', 'switch', { on: true }),
      tile('climate.ac', 'climate', { on: true }),
    ]),
    group('empty', 'Pantry', [tile('climate.ac', 'climate')]),
    group('hall', 'Hall', [
      tile('light.hall_1', 'light'),
      tile('light.hall_2', 'light', { unavailable: true }),
      // The same lamp on a second card is counted once.
      tile('light.kitchen', 'light', { on: true }),
    ]),
  ];

  it('groups the card lights by their room in Home’s order, with the lamps on plugs', () => {
    const panel = buildLightsPanel({ ...base, groups, states });
    expect(panel.rooms.map((room) => room.title)).toEqual(['Kitchen', 'Hall']);
    expect(at(panel.rooms, 0).lights.map((light) => light.tile.widget.entityId)).toEqual(['light.kitchen', 'switch.kitchen_ambient_light']);
    expect(at(panel.rooms, 1).lights.map((light) => light.tile.widget.entityId)).toEqual(['light.hall_1', 'light.hall_2']);
    expect(panel.rooms.flatMap((room) => room.lights).every((light) => light.hasCard)).toBe(true);
  });

  it('counts the lights on, never an unavailable one, and keeps them for "all off"', () => {
    const panel = buildLightsPanel({ ...base, groups, states });
    expect(panel.total).toBe(4);
    expect(panel.on).toBe(2);
    expect(panel.rooms.map((room) => room.on)).toEqual([2, 0]);
    expect(panel.onWidgets.map((item) => item.entityId)).toEqual(['light.kitchen', 'switch.kitchen_ambient_light']);
  });

  it('carries the brightness of a light that is on', () => {
    const panel = buildLightsPanel({ ...base, groups, states });
    expect(at(at(panel.rooms, 0).lights, 0).brightness).toBe(80);
    expect(at(at(panel.rooms, 0).lights, 1).brightness).toBeUndefined();
    expect(at(at(panel.rooms, 1).lights, 0).brightness).toBeUndefined();
  });

  it('is empty without lights', () => {
    const panel = buildLightsPanel({ ...base, groups: [group('kitchen', 'Kitchen', [tile('switch.kettle', 'switch', { on: true })])], states: {} });
    expect(panel).toMatchObject({ rooms: [], total: 0, on: 0, onWidgets: [] });
  });
});

describe('buildLightsPanel with the registry: every light Home Assistant knows', () => {
  const states: HaEntityStateMap = {
    'light.kitchen': { state: 'on', brightness: 60, rawAttributes: { friendly_name: 'Kitchen lamp' } },
    'light.bulb_05': { state: 'off', rawAttributes: { friendly_name: 'Bulb 05' } },
    'light.bulb_04': { state: 'on', brightness: 30, rawAttributes: { friendly_name: 'Bulb 04' } },
    'light.living_group': { state: 'off', rawAttributes: { friendly_name: 'Living lights' } },
    'light.hall_group': { state: 'off', rawAttributes: { friendly_name: 'Hall lights' } },
    'light.attic': { state: 'off', rawAttributes: { friendly_name: 'Attic bulb' } },
    'light.feeder_indicator': { state: 'on', rawAttributes: { friendly_name: 'Feeder indicator' } },
    'light.hidden_one': { state: 'on', rawAttributes: { friendly_name: 'Hidden' } },
    'light.disabled_one': { state: 'on', rawAttributes: { friendly_name: 'Disabled' } },
    'light.flood': { state: 'unavailable', rawAttributes: { friendly_name: 'Flood' } },
    'switch.greeac_lumini': { state: 'on', rawAttributes: { friendly_name: 'GreeAC Lumini', icon: 'mdi:lightbulb' } },
    'switch.kettle': { state: 'on', rawAttributes: { friendly_name: 'Kettle', device_class: 'outlet' } },
  };
  const registry = {
    entities: [
      { entityId: 'light.kitchen', deviceId: 'dev-kitchen' },
      { entityId: 'light.bulb_05', deviceId: 'dev-bulb-05' },
      { entityId: 'light.bulb_04', deviceId: 'dev-bulb-04' },
      // Its own room wins over its device's.
      { entityId: 'light.living_group', areaId: 'living', deviceId: 'dev-kitchen' },
      { entityId: 'light.hall_group' },
      { entityId: 'light.attic', deviceId: 'dev-attic' },
      { entityId: 'light.feeder_indicator', deviceId: 'dev-kitchen', entityCategory: 'config' },
      { entityId: 'light.hidden_one', hiddenBy: 'user' },
      { entityId: 'light.disabled_one', disabledBy: 'user' },
      { entityId: 'light.flood', deviceId: 'dev-bedroom' },
      { entityId: 'switch.greeac_lumini', deviceId: 'dev-ac' },
      { entityId: 'switch.kettle', deviceId: 'dev-kitchen' },
    ],
    devices: [
      { id: 'dev-kitchen', areaId: 'kitchen' },
      { id: 'dev-bulb-05', areaId: 'living' },
      { id: 'dev-bulb-04', areaId: 'living' },
      { id: 'dev-attic', areaId: 'attic' },
      { id: 'dev-bedroom', areaId: 'bedroom' },
      { id: 'dev-ac', areaId: 'living' },
    ],
  };
  const areas = [
    { area_id: 'kitchen', name: 'Kitchen area' },
    { area_id: 'living', name: 'Living room' },
    { area_id: 'attic', name: 'Attic' },
    { area_id: 'bedroom', name: 'Bedroom' },
  ];
  // Home has a card for the kitchen lamp only, in a section the owner renamed.
  const groups = [group('kitchen', 'Kitchen', [tile('light.kitchen', 'light', { on: true, title: 'Kitchen lamp' })])];

  it('lists every light and lamp switch, card or not, leaving out hidden, disabled and settings', () => {
    const panel = buildLightsPanel({ ...base, groups, states, areas, registry, hiddenEntityIds: new Set(['light.hidden_one']) });
    const ids = panel.rooms.flatMap((room) => room.lights.map((light) => light.tile.widget.entityId));
    expect(ids).toHaveLength(8);
    expect(ids).not.toContain('light.feeder_indicator');
    expect(ids).not.toContain('light.hidden_one');
    expect(ids).not.toContain('light.disabled_one');
    expect(ids).not.toContain('switch.kettle');
    expect(ids).toContain('switch.greeac_lumini');
  });

  it('puts the rooms with a light on first, then Home’s rooms, then the rest by name, then no room', () => {
    const panel = buildLightsPanel({ ...base, groups, states, areas, registry });
    expect(panel.rooms.map((room) => [room.title, room.lights.map((light) => light.tile.presentation.name)])).toEqual([
      ['Kitchen', ['Kitchen lamp']],
      ['Living room', ['Bulb 04', 'Bulb 05', 'GreeAC Lumini', 'Living lights']],
      ['Attic', ['Attic bulb']],
      ['Bedroom', ['Flood']],
      ['No room', ['Hall lights']],
    ]);
    expect(panel.rooms.at(-1)).toMatchObject({ id: '', areaId: null });
  });

  it('moves a Home room below the rooms with a light on while its own are off, and keeps no room last', () => {
    const dark = {
      ...states,
      'light.kitchen': { state: 'off', rawAttributes: { friendly_name: 'Kitchen lamp' } },
      'light.hall_group': { state: 'on', rawAttributes: { friendly_name: 'Hall lights' } },
    };
    const offGroups = [group('kitchen', 'Kitchen', [tile('light.kitchen', 'light', { title: 'Kitchen lamp' })])];
    const panel = buildLightsPanel({ ...base, groups: offGroups, states: dark, areas, registry });
    expect(panel.rooms.map((room) => room.title)).toEqual(['Living room', 'Kitchen', 'Attic', 'Bedroom', 'No room']);
  });

  it('keeps Home’s own tile for a card and makes a transient one otherwise', () => {
    const panel = buildLightsPanel({ ...base, groups, states, areas, registry });
    const kitchen = at(at(panel.rooms, 0).lights, 0);
    expect(kitchen.hasCard).toBe(true);
    expect(kitchen.tile).toBe(at(at(groups, 0).tiles, 0));
    const bulb = at(at(panel.rooms, 1).lights, 0);
    expect(bulb.hasCard).toBe(false);
    expect(bulb.tile.widget).toMatchObject({ id: 'transient:light.bulb_04', kind: 'light', entityId: 'light.bulb_04', title: 'Bulb 04' });
    expect(bulb.brightness).toBe(30);
    expect(at(at(panel.rooms, 1).lights, 2).tile.widget.kind).toBe('switch');
  });

  it('counts every light on, card or not, for "all off"', () => {
    const panel = buildLightsPanel({ ...base, groups, states, areas, registry });
    expect(panel.total).toBe(8);
    expect(panel.onWidgets.map((item) => item.entityId)).toEqual(['light.kitchen', 'light.bulb_04', 'switch.greeac_lumini']);
  });

  it('reuses the tile of a light whose state did not change, and not across languages', () => {
    const cache = createLightsCache();
    const first = buildLightsPanel({ ...base, groups, states, areas, registry, cache });
    const second = buildLightsPanel({
      ...base,
      groups,
      states: { ...states, 'light.bulb_05': { state: 'on', rawAttributes: { friendly_name: 'Bulb 05' } } },
      areas,
      registry,
      cache,
    });
    const tileOf = (panel: ReturnType<typeof buildLightsPanel>, entityId: string) =>
      panel.rooms.flatMap((room) => room.lights).find((light) => light.tile.widget.entityId === entityId)?.tile;
    expect(tileOf(second, 'light.bulb_04')).toBe(tileOf(first, 'light.bulb_04'));
    expect(tileOf(second, 'light.bulb_05')).not.toBe(tileOf(first, 'light.bulb_05'));
    const romanian = buildLightsPanel({ ...base, locale: 'ro', groups, states, areas, registry, cache });
    expect(tileOf(romanian, 'light.bulb_04')).not.toBe(tileOf(first, 'light.bulb_04'));
  });

  it('waits for the registry before listing lights without a card', () => {
    const panel = buildLightsPanel({ ...base, groups, states, areas, registry: { entities: [], devices: [] } });
    expect(panel.total).toBe(1);
  });
});

describe('lightsPowerCommands ("all off" and its undo)', () => {
  it('turns each device off with its own domain, once, confirmed by its state', () => {
    const commands = lightsPowerCommands(
      ['light.kitchen', 'switch.kitchen_ambient_light', 'input_boolean.lamp', 'fan.ceiling_light', 'light.kitchen'],
      false,
      'Did not confirm',
    );
    expect(commands.map(({ entityId, domain, service, key }) => ({ entityId, domain, service, key }))).toEqual([
      { entityId: 'light.kitchen', domain: 'light', service: 'turn_off', key: 'lights-all-off' },
      { entityId: 'switch.kitchen_ambient_light', domain: 'switch', service: 'turn_off', key: 'lights-all-off' },
      { entityId: 'input_boolean.lamp', domain: 'input_boolean', service: 'turn_off', key: 'lights-all-off' },
      { entityId: 'fan.ceiling_light', domain: 'homeassistant', service: 'turn_off', key: 'lights-all-off' },
    ]);
    expect(commands.every((command) => command.errorMessage === 'Did not confirm' && command.confirmation === 'entity_state')).toBe(true);
    expect(at(commands, 0).timeoutMs).toBeLessThan(at(commands, 1).timeoutMs);

    const confirm = at(commands, 0).confirm!;
    expect(confirm({ state: 'off' })).toBe(true);
    expect(confirm({ state: 'on' })).toBe(false);
    // The optimistic layer's own reading wins over the raw state.
    expect(confirm({ state: 'on', toggleOn: false })).toBe(true);
  });

  it('turns the same devices back on for the undo', () => {
    const commands = lightsPowerCommands(['light.kitchen'], true, 'Did not confirm');
    expect(commands[0]).toMatchObject({ service: 'turn_on', key: 'lights-all-on' });
    expect(at(commands, 0).confirm!({ state: 'on' })).toBe(true);
    expect(at(commands, 0).confirm!({ state: 'off' })).toBe(false);
  });
});
