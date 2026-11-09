import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import { addLocalDays, HOUR_MS, listBuckets, resolveEnergyPeriodWindow } from './energyCalendar';
import { blendedPrice, measureNightShare } from './energyCost';
import { buildEnergyPeriodReport, relativeChange, sumPoints } from './energyInsightsModel';
import { resolveEnergySources, type EnergyCardInput, type EnergySources } from './energySources';
import { dailyTotals, detectHighUsageDay, detectLongRunningDevice, median } from './energyUnusualUse';
import type { StatisticMetadata, StatisticRow } from './energyStatisticsProtocol';
import type { EnergyTariff } from './energyTariff';

// Wednesday 30 September 2026, 14:25 local time: no daylight saving change
// in the eight weeks before it.
const NOW = new Date(2026, 8, 30, 14, 25).getTime();
const TODAY = new Date(2026, 8, 30).getTime();
const YESTERDAY = new Date(2026, 8, 29).getTime();

function local(year: number, month: number, day: number, hour = 0) {
  return new Date(year, month - 1, day, hour).getTime();
}

/** One row per hour from `start`, `count` of them. */
function hourly(start: number, count: number, value: (hourStart: number) => Partial<StatisticRow>): StatisticRow[] {
  return Array.from({ length: count }, (_, index) => {
    const hourStart = start + index * HOUR_MS;
    return { start: hourStart, end: hourStart + HOUR_MS, change: null, mean: null, ...value(hourStart) };
  });
}

function daily(start: number, count: number, value: (dayStart: number) => Partial<StatisticRow>): StatisticRow[] {
  return Array.from({ length: count }, (_, index) => {
    const dayStart = addLocalDays(start, index);
    return { start: dayStart, end: addLocalDays(dayStart, 1), change: null, mean: null, ...value(dayStart) };
  });
}

const FLAT: EnergyTariff = { currency: 'RON', dayPrice: 1, night: null, monthlyFee: null };
const DAY_NIGHT: EnergyTariff = {
  currency: 'RON',
  dayPrice: 1,
  night: { price: 0.5, startHour: 22, endHour: 6 },
  monthlyFee: 30,
};

function meta(statisticId: string, kind: 'energy' | 'power'): StatisticMetadata {
  return {
    statisticId,
    unitClass: kind,
    unit: kind === 'energy' ? 'kWh' : 'W',
    hasSum: kind === 'energy',
    hasMean: kind === 'power',
    name: null,
  };
}

// Two plugs: one with an energy counter, one that only measures power.
const CARDS: EnergyCardInput[] = [
  {
    id: 'kettle',
    label: 'Kettle',
    powerEntityId: 'sensor.kettle_power',
    todayEnergyEntityId: '',
    monthEnergyEntityId: 'sensor.kettle_energy',
  },
  { id: 'heater', label: '', powerEntityId: 'sensor.heater_power', todayEnergyEntityId: '', monthEnergyEntityId: '' },
];
const METADATA = [meta('sensor.kettle_energy', 'energy'), meta('sensor.kettle_power', 'power'), meta('sensor.heater_power', 'power')];
const NAMES = { 'sensor.kettle_power': 'Kettle power', 'sensor.heater_power': 'Heater', 'sensor.kettle_energy': 'Kettle energy' };

function cardSources(): EnergySources {
  return resolveEnergySources({ prefs: null, costSensors: {}, cards: CARDS, metadata: METADATA, entityNames: NAMES });
}

describe('periods', () => {
  it('sets today against yesterday, hour by hour', () => {
    const window = resolveEnergyPeriodWindow('today', NOW);
    expect(window.current).toEqual({ start: TODAY, end: local(2026, 10, 1) });
    expect(window.previous).toEqual({ start: YESTERDAY, end: TODAY });
    expect(window.bucket).toBe('hour');
    expect(listBuckets(window.current, 'hour')).toHaveLength(24);
  });

  it('starts weeks on Monday and months on the first', () => {
    const week = resolveEnergyPeriodWindow('week', NOW);
    expect(week.current.start).toBe(local(2026, 9, 28));
    expect(week.previous.start).toBe(local(2026, 9, 21));
    expect(listBuckets(week.current, 'day')).toHaveLength(7);

    const month = resolveEnergyPeriodWindow('month', NOW);
    expect(month.current).toEqual({ start: local(2026, 9, 1), end: local(2026, 10, 1) });
    expect(month.previous.start).toBe(local(2026, 8, 1));
    expect(month.lastYear).toEqual({ start: local(2025, 9, 1), end: local(2025, 10, 1) });
    expect(listBuckets(month.current, 'day')).toHaveLength(30);
  });

  it('asks for months over a year', () => {
    const year = resolveEnergyPeriodWindow('year', NOW);
    expect(year.current).toEqual({ start: local(2026, 1, 1), end: local(2027, 1, 1) });
    expect(year.fetch).toBe('month');
    expect(listBuckets(year.current, 'month')).toHaveLength(12);
  });
});

describe('sources', () => {
  it('reads a plug from its energy counter, else from its power sensor as an estimate', () => {
    const sources = cardSources();
    expect(sources.mode).toBe('devices');
    expect(sources.grid).toBeNull();
    expect(sources.devices.map((device) => [device.id, device.name, device.series])).toEqual([
      ['kettle', 'Kettle', { statisticId: 'sensor.kettle_energy', kind: 'energy' }],
      ['heater', 'Heater', { statisticId: 'sensor.heater_power', kind: 'power' }],
    ]);
    expect(at(sources.devices, 0).powerStatisticId).toBe('sensor.kettle_power');
  });

  it('does not read an energy entity that keeps no statistics, and skips plugs this home lacks', () => {
    const sources = resolveEnergySources({
      prefs: null,
      costSensors: {},
      cards: [
        { ...at(CARDS, 0), monthEnergyEntityId: 'sensor.no_statistics' },
        { id: 'gone', label: '', powerEntityId: 'sensor.gone', todayEnergyEntityId: '', monthEnergyEntityId: '' },
      ],
      metadata: [meta('sensor.kettle_power', 'power')],
      entityNames: { 'sensor.kettle_power': 'Kettle power' },
    });
    expect(sources.devices).toHaveLength(1);
    expect(at(sources.devices, 0).series).toEqual({ statisticId: 'sensor.kettle_power', kind: 'power' });
  });

  it('trusts the configuration when Home Assistant could not list its statistics', () => {
    const sources = resolveEnergySources({ prefs: null, costSensors: {}, cards: CARDS, metadata: null, entityNames: {} });
    expect(at(sources.devices, 0).series).toEqual({ statisticId: 'sensor.kettle_energy', kind: 'energy' });
  });

  it('uses the Energy dashboard: meter, costs all or nothing, devices inside others not counted twice', () => {
    const prefs = {
      gridImports: [
        { statEnergyFrom: 'sensor.grid_in', statCost: null },
        { statEnergyFrom: 'sensor.grid_in_night', statCost: 'sensor.grid_in_night_cost' },
      ],
      gridExports: ['sensor.grid_out'],
      gridPower: ['sensor.grid_power'],
      solar: ['sensor.solar'],
      batteryOut: [],
      batteryIn: [],
      devices: [
        { statConsumption: 'sensor.boiler', name: 'Boiler', statRate: null, includedInStat: null },
        { statConsumption: 'sensor.boiler_pump', name: null, statRate: null, includedInStat: 'sensor.boiler' },
      ],
    };
    const withCosts = resolveEnergySources({
      prefs,
      costSensors: { 'sensor.grid_in': 'sensor.grid_in_cost' },
      cards: CARDS,
      metadata: null,
      entityNames: { 'sensor.boiler_pump': 'Pump' },
    });
    expect(withCosts.mode).toBe('energy_dashboard');
    expect(withCosts.grid?.imports).toEqual(['sensor.grid_in', 'sensor.grid_in_night']);
    expect(withCosts.costStatisticIds).toEqual(['sensor.grid_in_cost', 'sensor.grid_in_night_cost']);
    expect(withCosts.devices.map((device) => [device.name, device.countsInTotal])).toEqual([
      ['Boiler', true],
      ['Pump', false],
    ]);
    expect(withCosts.housePowerEntityIds).toEqual(['sensor.grid_power']);

    const partialCosts = resolveEnergySources({ prefs, costSensors: {}, cards: CARDS, metadata: null, entityNames: {} });
    expect(partialCosts.costStatisticIds).toEqual([]);

    const noDevices = resolveEnergySources({
      prefs: { ...prefs, devices: [] },
      costSensors: {},
      cards: CARDS,
      metadata: METADATA,
      entityNames: NAMES,
    });
    expect(noDevices.devices.map((device) => device.id)).toEqual(['kettle', 'heater']);
  });
});

describe('a period report', () => {
  // The kettle uses 0.1 kWh an hour today and 0.2 yesterday; the heater draws
  // 500 W all the time (0.5 kWh an hour, estimated). Today has 14 complete hours.
  function todayRows() {
    return {
      'sensor.kettle_energy': [
        ...hourly(YESTERDAY, 24, () => ({ change: 0.2 })),
        ...hourly(TODAY, 14, () => ({ change: 0.1 })),
      ],
      'sensor.heater_power': hourly(YESTERDAY, 38, () => ({ mean: 500 })),
    };
  }

  it('adds up today, compares with yesterday at the same hour, and ranks the devices', () => {
    const report = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('today', NOW),
      sources: cardSources(),
      rows: todayRows(),
      cost: { source: 'none' },
      now: NOW,
    });
    expect(report.totalKWh).toBeCloseTo(14 * 0.6);
    expect(report.previousToDate?.kWh).toBeCloseTo(14 * 0.7);
    expect(report.previousTotal?.kWh).toBeCloseTo(24 * 0.7);
    expect(relativeChange(report.totalKWh, report.previousToDate?.kWh)).toBeCloseTo(0.6 / 0.7 - 1);
    expect(report.buckets).toHaveLength(24);
    expect(report.buckets[13]).toMatchObject({ kWh: expect.closeTo(0.6), state: 'past' });
    expect(report.buckets[14]).toMatchObject({ kWh: null, state: 'current' });
    expect(at(report.buckets, 15).state).toBe('future');
    expect(report.devices.map((device) => [device.id, device.estimated])).toEqual([
      ['heater', true],
      ['kettle', false],
    ]);
    expect(at(report.devices, 0).share).toBeCloseTo(7 / 8.4);
    expect(report.hasEstimatedDevices).toBe(true);
    expect(report.untrackedKWh).toBeNull();
    expect(report.totalCost).toBeNull();
    expect(report.costSource).toBe('none');
  });

  it('prices every hour at its own tariff, night hours at the night price', () => {
    const flat = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('today', NOW),
      sources: cardSources(),
      rows: todayRows(),
      cost: { source: 'tariff', tariff: FLAT, nightShare: null },
      now: NOW,
    });
    expect(flat.energyCost).toBeCloseTo(8.4);
    expect(flat.totalCost).toBeCloseTo(8.4);
    expect(flat.fixedFee).toBeNull();

    const split = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('today', NOW),
      sources: cardSources(),
      rows: todayRows(),
      cost: { source: 'tariff', tariff: DAY_NIGHT, nightShare: null },
      now: NOW,
    });
    // 00-06 at 0.5 lei (6 x 0.6 kWh), 06-14 at 1 lei (8 x 0.6 kWh). No fee on a day.
    expect(split.energyCost).toBeCloseTo(6 * 0.6 * 0.5 + 8 * 0.6);
    expect(split.totalCost).toBeCloseTo(split.energyCost as number);
    expect(split.fixedFee).toBeNull();
    expect(split.costEstimated).toBe(false);
    expect(at(split.buckets, 0).cost).toBeCloseTo(0.3);
    expect(at(split.buckets, 6).cost).toBeCloseTo(0.6);
  });

  it('adds the monthly fee to the month, and one per month begun to the year', () => {
    const monthRows = {
      'sensor.kettle_energy': hourly(local(2026, 8, 1), (31 + 29) * 24 + 14, () => ({ change: 0.1 })),
    };
    const month = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('month', NOW),
      sources: cardSources(),
      rows: monthRows,
      cost: { source: 'tariff', tariff: DAY_NIGHT, nightShare: null },
      now: NOW,
    });
    expect(month.fixedFee).toBe(30);
    expect(month.totalCost).toBeCloseTo((month.energyCost as number) + 30);
    expect(month.buckets).toHaveLength(30);
    expect(at(month.buckets, 28).kWh).toBeCloseTo(2.4);
    expect(month.previousToDate?.kWh).toBeCloseTo((29 * 24 + 14) * 0.1);

    const yearRows = {
      'sensor.kettle_energy': Array.from({ length: 9 }, (_, index) => ({
        start: local(2026, index + 1, 1),
        end: local(2026, index + 2, 1),
        change: 10,
        mean: null,
      })),
    };
    const year = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('year', NOW),
      sources: cardSources(),
      rows: yearRows,
      cost: { source: 'tariff', tariff: DAY_NIGHT, nightShare: 0.25 },
      now: NOW,
    });
    expect(year.totalKWh).toBe(90);
    expect(year.fixedFee).toBe(9 * 30);
    // A month only has a total: its price is the day and night blend.
    expect(year.energyCost).toBeCloseTo(90 * (0.75 * 1 + 0.25 * 0.5));
    expect(year.costEstimated).toBe(true);
    expect(year.buckets[9]).toMatchObject({ kWh: null, state: 'future' });
  });

  it('computes the house from the Energy dashboard meter and shows what the devices miss', () => {
    const sources: EnergySources = {
      mode: 'energy_dashboard',
      grid: { imports: ['sensor.grid_in'], exports: ['sensor.grid_out'], solar: ['sensor.solar'], batteryOut: [], batteryIn: [] },
      costStatisticIds: ['sensor.grid_cost'],
      devices: [
        {
          id: 'sensor.boiler',
          name: 'Boiler',
          series: { statisticId: 'sensor.boiler', kind: 'energy' },
          powerStatisticId: null,
          powerEntityId: null,
          countsInTotal: true,
        },
      ],
      housePowerEntityIds: [],
    };
    const rows = {
      'sensor.grid_in': hourly(TODAY, 2, () => ({ change: 1 })),
      'sensor.grid_out': hourly(TODAY, 2, () => ({ change: 0.25 })),
      'sensor.solar': hourly(TODAY, 2, () => ({ change: 0.5 })),
      'sensor.boiler': hourly(TODAY, 2, () => ({ change: 0.4 })),
      'sensor.grid_cost': hourly(TODAY, 2, () => ({ change: 0.9 })),
    };
    const report = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('today', NOW),
      sources,
      rows,
      cost: { source: 'energy_dashboard' },
      now: NOW,
    });
    expect(report.totalKWh).toBeCloseTo(2 * (1 + 0.5 - 0.25));
    expect(report.solarKWh).toBeCloseTo(1);
    expect(report.energyCost).toBeCloseTo(1.8);
    expect(report.costSource).toBe('energy_dashboard');
    expect(report.untrackedKWh).toBeCloseTo(2.5 - 0.8);

    // A tariff applies to what was bought from the grid, not to the solar share.
    const tariffed = buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow('today', NOW),
      sources,
      rows,
      cost: { source: 'tariff', tariff: FLAT, nightShare: null },
      now: NOW,
    });
    expect(tariffed.energyCost).toBeCloseTo(2);
  });

  it('counts a straddled month in proportion to the time before the limit', () => {
    const points = new Map([
      [local(2026, 1, 1), 31],
      [local(2026, 2, 1), 28],
    ]);
    const range = { start: local(2026, 1, 1), end: local(2027, 1, 1) };
    const limit = local(2026, 2, 15) - range.start;
    expect(sumPoints(points, range, 'month', limit)).toBeCloseTo(31 + 14);
    expect(sumPoints(points, range, 'month')).toBe(59);
    expect(sumPoints(new Map(), range, 'month')).toBeNull();
  });
});

describe('tariff helpers', () => {
  it('measures the night share and blends a month price', () => {
    const points = new Map([
      [local(2026, 9, 29, 23), 3],
      [local(2026, 9, 29, 12), 1],
    ]);
    expect(measureNightShare(points, DAY_NIGHT)).toBeCloseTo(0.75);
    expect(measureNightShare(points, FLAT)).toBeNull();
    expect(blendedPrice(DAY_NIGHT, 0.75)).toBeCloseTo(0.625);
    // Without a measurement, energy is spread evenly: 8 of 24 hours at night.
    expect(blendedPrice(DAY_NIGHT, null)).toBeCloseTo((16 * 1 + 8 * 0.5) / 24);
    expect(blendedPrice(FLAT, 0.9)).toBe(1);
  });
});

describe('unusual days', () => {
  function days(values: Record<number, number>) {
    return Object.entries(values).map(([dayStart, kWh]) => ({ dayStart: Number(dayStart), kWh }));
  }

  function wednesdays(kWh: number[]) {
    return Object.fromEntries(kWh.map((value, index) => [addLocalDays(TODAY, -7 * (index + 1)), value]));
  }

  it('flags today once it passes 1.5 times the usual same weekday', () => {
    const result = detectHighUsageDay(days({ ...wednesdays([5, 5, 4, 6, 5, 5, 5, 5]), [TODAY]: 8 }), NOW);
    expect(result).toMatchObject({ dayStart: TODAY, kWh: 8, baselineKWh: 5, samples: 8, isToday: true });
    expect(result?.ratio).toBeCloseTo(1.6);
  });

  it('flags yesterday against the previous Tuesdays when today is fine', () => {
    const tuesdays = Object.fromEntries(
      [4, 4, 5, 4].map((value, index) => [addLocalDays(YESTERDAY, -7 * (index + 1)), value]),
    );
    const result = detectHighUsageDay(
      days({ ...tuesdays, ...wednesdays([5, 5, 5, 5]), [YESTERDAY]: 9, [TODAY]: 3 }),
      NOW,
    );
    expect(result).toMatchObject({ dayStart: YESTERDAY, baselineKWh: 4, isToday: false });
  });

  it('stays quiet below the ratio, for tiny amounts and without enough history', () => {
    expect(detectHighUsageDay(days({ ...wednesdays([5, 5, 5, 5]), [TODAY]: 7 }), NOW)).toBeNull();
    // 0.02 kWh against 0.005 is four times as much, and still nothing.
    expect(detectHighUsageDay(days({ ...wednesdays([0.005, 0.005, 0.005, 0.005]), [TODAY]: 0.02 }), NOW)).toBeNull();
    expect(detectHighUsageDay(days({ ...wednesdays([5, 5, 5]), [TODAY]: 20 }), NOW)).toBeNull();
  });

  it('builds daily totals from day rows, a power sensor only over complete hours', () => {
    const sources = cardSources();
    const totals = dailyTotals(
      sources,
      {
        'sensor.kettle_energy': daily(YESTERDAY, 2, () => ({ change: 1 })),
        'sensor.heater_power': daily(YESTERDAY, 2, () => ({ mean: 100 })),
      },
      NOW,
    );
    expect(totals).toEqual([
      { dayStart: YESTERDAY, kWh: expect.closeTo(1 + 2.4) },
      { dayStart: TODAY, kWh: expect.closeTo(1 + 1.4) },
    ]);
  });

  it('takes the middle of the values as the median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('devices on longer than usual', () => {
  const baselineStart = addLocalDays(TODAY, -28);

  function series(onHoursPerDay: number, onHoursToday: number, days = 28) {
    const points = [];
    for (let day = 0; day < days; day += 1) {
      const dayStart = addLocalDays(baselineStart + (28 - days) * 24 * HOUR_MS, day);
      for (let hour = 0; hour < 24; hour += 1) {
        points.push({ start: dayStart + hour * HOUR_MS, watts: hour < onHoursPerDay ? 18 : 0 });
      }
    }
    for (let hour = 0; hour < 14; hour += 1) {
      points.push({ start: TODAY + hour * HOUR_MS, watts: hour < onHoursToday ? 18 : 0.5 });
    }
    return points;
  }

  it('flags a light on 7 hours today when it is usually on for 2', () => {
    const result = detectLongRunningDevice(
      [{ deviceId: 'light', name: 'Kitchen light', entityId: 'sensor.light_power', points: series(2, 7) }],
      NOW,
    );
    expect(result).toEqual({
      deviceId: 'light',
      name: 'Kitchen light',
      entityId: 'sensor.light_power',
      hoursToday: 7,
      typicalHours: 2,
      baselineDays: 28,
    });
  });

  it('flags a device that is usually off after 3 hours, never one that is always on', () => {
    const usuallyOff = { deviceId: 'fan', name: 'Fan', entityId: 'sensor.fan_power', points: series(0, 3) };
    expect(detectLongRunningDevice([usuallyOff], NOW)?.deviceId).toBe('fan');
    expect(detectLongRunningDevice([{ ...usuallyOff, points: series(0, 2) }], NOW)).toBeNull();
    const fridge = { deviceId: 'fridge', name: 'Fridge', entityId: 'sensor.fridge_power', points: series(24, 14) };
    expect(detectLongRunningDevice([fridge], NOW)).toBeNull();
  });

  it('needs a week of history, and picks the device furthest above its usual', () => {
    const young = { deviceId: 'new', name: 'New plug', entityId: 'sensor.new_power', points: series(0, 10, 5) };
    expect(detectLongRunningDevice([young], NOW)).toBeNull();
    const light = { deviceId: 'light', name: 'Light', entityId: 'sensor.light_power', points: series(2, 7) };
    const fan = { deviceId: 'fan', name: 'Fan', entityId: 'sensor.fan_power', points: series(0, 9) };
    expect(detectLongRunningDevice([light, fan], NOW)?.deviceId).toBe('fan');
  });
});
