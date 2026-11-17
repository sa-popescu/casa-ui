import { describe, expect, it } from 'vitest';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Consumable } from '../profiles/profileTypes';
import {
  consumableState,
  consumablesSensorId,
  dueAt,
  parseReplacedDates,
  replacedDatesOf,
  resolveConsumables,
  type ResolvedConsumable,
} from './consumableModel';

const DAY = 24 * 60 * 60 * 1000;
const label = (en: string) => ({ text: { en } });
const filter: Consumable = { id: 'filter', label: label('Filter'), icon: 'wind', every: { amount: 6, unit: 'months' } };
const water: Consumable = { id: 'water', label: label('Water'), icon: 'droplets', sensor: { slot: 'lowWater' } };
const level: Consumable = { id: 'food', label: label('Food'), icon: 'paw-print', sensor: { entity: 'sensor.feeder_food' }, below: 20 };

describe("an appliance's consumables", () => {
  const slots = { lowWater: [{ entityId: 'binary_sensor.lv600s_low_water' }] };
  const deviceEntityIds = new Set(['binary_sensor.lv600s_low_water', 'sensor.feeder_food']);

  it("are its kind's, less the ones it leaves out, then its own", () => {
    const resolved = resolveConsumables({ kindConsumables: [filter, water], slots, deviceEntityIds, hidden: ['filter'], deviceConsumables: [level] });
    expect(resolved).toEqual([
      { consumable: water, source: 'kind', sensorEntityId: 'binary_sensor.lv600s_low_water' },
      { consumable: level, source: 'device', sensorEntityId: 'sensor.feeder_food' },
    ]);
  });

  it('leave out one reading a sensor the device does not have, and an own one with a kind id', () => {
    const resolved = resolveConsumables({
      kindConsumables: [filter, water],
      slots: {},
      deviceEntityIds: new Set(),
      deviceConsumables: [level, { ...filter, label: label('Another filter') }],
    });
    expect(resolved.map((entry) => entry.consumable.id)).toEqual(['filter']);
  });
});

describe('when one kept by time is due', () => {
  it('adds days, weeks and calendar months, the 31st becoming the last day of a shorter month', () => {
    const start = new Date(2026, 0, 31, 9, 0).getTime();
    expect(dueAt(start, { amount: 10, unit: 'days' })).toBe(start + 10 * DAY);
    expect(dueAt(start, { amount: 2, unit: 'weeks' })).toBe(start + 14 * DAY);
    const month = new Date(dueAt(start, { amount: 1, unit: 'months' }));
    expect([month.getFullYear(), month.getMonth(), month.getDate(), month.getHours()]).toEqual([2026, 1, 28, 9]);
    const year = new Date(dueAt(start, { amount: 12, unit: 'months' }));
    expect([year.getFullYear(), year.getMonth(), year.getDate()]).toEqual([2027, 0, 31]);
  });
});

describe('where a consumable stands', () => {
  const byTime: ResolvedConsumable = { consumable: { ...filter, every: { amount: 30, unit: 'days' } }, source: 'kind', sensorEntityId: null };
  const replacedAt = Date.UTC(2026, 10, 1);
  const dates = { lv600s: { filter: { at: replacedAt, by: 'Andreea' } } };
  const at = (days: number) => consumableState(byTime, 'lv600s', dates, {}, replacedAt + days * DAY);

  it('is not known by time until someone marks it replaced', () => {
    expect(consumableState(byTime, 'lv600s', {}, {}, replacedAt)).toEqual({ measure: 'time', level: 'unknown' });
  });

  it('is fine, then soon a week before, then due, with what is left', () => {
    expect(at(10)).toMatchObject({ level: 'ok', dueAt: replacedAt + 30 * DAY, replaced: { by: 'Andreea' } });
    expect((at(10) as { left: number }).left).toBeCloseTo(20 / 30);
    expect(at(23).level).toBe('soon');
    expect(at(30).level).toBe('due');
    expect((at(40) as { left: number }).left).toBe(0);
  });

  it('is never soon for more than half its interval', () => {
    const weekly: ResolvedConsumable = { ...byTime, consumable: { ...filter, every: { amount: 1, unit: 'weeks' }, soonDays: 7 } };
    expect(consumableState(weekly, 'lv600s', dates, {}, replacedAt + 2 * DAY).level).toBe('ok');
    expect(consumableState(weekly, 'lv600s', dates, {}, replacedAt + 4 * DAY).level).toBe('soon');
  });

  it('reads a flag: on is due, off is fine, unknown or unavailable is not known', () => {
    const flag: ResolvedConsumable = { consumable: water, source: 'kind', sensorEntityId: 'binary_sensor.low' };
    const with_ = (state: string) => consumableState(flag, 'lv600s', {}, { 'binary_sensor.low': { state } } as HaEntityStateMap, 0).level;
    expect([with_('on'), with_('off'), with_('unknown'), with_('unavailable')]).toEqual(['due', 'ok', 'unknown', 'unknown']);
  });

  it('reads a number: due at or below its threshold, as a percentage when it is one', () => {
    const food: ResolvedConsumable = { consumable: level, source: 'device', sensorEntityId: 'sensor.feeder_food' };
    const with_ = (state: string, unit?: string) =>
      consumableState(food, 'feeder', {}, { 'sensor.feeder_food': { state, rawAttributes: unit ? { unit_of_measurement: unit } : {} } } as HaEntityStateMap, 0);
    expect(with_('35', '%')).toEqual({ measure: 'sensor', level: 'ok', value: 35, unit: '%', percent: 35 });
    expect(with_('20', '%').level).toBe('due');
    expect(with_('2')).toEqual({ measure: 'sensor', level: 'due', value: 2, unit: null, percent: null });
    expect(with_('').level).toBe('unknown');
  });
});

describe("the integration's sensor", () => {
  const sensorId = 'sensor.consumabile_casa_ui';
  const replaced = {
    lv600s: { filter: { at: '2026-05-14T08:30:00+00:00', by: 'Andreea' }, 'Bad Id': { at: '2026-05-14T08:30:00+00:00' }, water: { at: 'never' } },
    '../x': { filter: { at: '2026-05-14T08:30:00+00:00' } },
  };
  const states = { [sensorId]: { state: '2026-05-14T08:30:00+00:00', rawAttributes: { replaced } } } as HaEntityStateMap;
  const entities: HaEntityRegistryEntry[] = [
    { entityId: 'sensor.casa_ui_kitchen_tablet_battery', platform: 'casaui' },
    { entityId: sensorId, platform: 'casaui' },
  ];

  it("is found by being Casa UI's with the dates, whatever its id", () => {
    expect(consumablesSensorId(entities, states)).toBe(sensorId);
    expect(consumablesSensorId([{ entityId: sensorId, platform: 'template' }], states)).toBeNull();
  });

  it('gives the dates that check out, and none while there is no sensor', () => {
    expect(replacedDatesOf(entities, states)).toEqual({ lv600s: { filter: { at: Date.parse('2026-05-14T08:30:00+00:00'), by: 'Andreea' } } });
    expect(replacedDatesOf([], states)).toEqual({});
    expect(parseReplacedDates('nope')).toEqual({});
  });
});
