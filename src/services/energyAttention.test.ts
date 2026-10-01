import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { at } from '../test/must';
import {
  buildEnergyAttentionItems,
  checkEnergyAnomalies,
  ENERGY_ANOMALIES_STORAGE_KEY,
  getEnergyAnomaliesSnapshot,
  parseStoredEnergyAnomalies,
  setEnergyAnomalies,
  type EnergyAnomalies,
} from './energyAttention';
import { clearEnergyStatisticsCache } from './energyStatisticsClient';
import { createFakeEnergyHa } from './energyFakeHa.fixture';
import { addLocalDays, startOfLocalDay } from './energyInsightsModel';
import type { EnergyCardInput } from './energyInsightsModel';

const NOW = new Date(2026, 8, 30, 14, 25).getTime();
const TODAY = startOfLocalDay(NOW);

const CARDS: EnergyCardInput[] = [
  {
    id: 'ozone-purifier',
    label: '',
    powerEntityId: 'sensor.socket_ozonepurifier_current_consumption',
    todayEnergyEntityId: 'sensor.socket_ozonepurifier_today_s_consumption',
    monthEnergyEntityId: 'sensor.socket_ozonepurifier_this_month_s_consumption',
  },
  { id: 'air-filter', label: '', powerEntityId: 'sensor.light_air_base_filter_power', todayEnergyEntityId: '', monthEnergyEntityId: '' },
];
const NAMES = {
  'sensor.socket_ozonepurifier_current_consumption': 'Socket - OzonePurifier Current consumption',
  'sensor.socket_ozonepurifier_this_month_s_consumption': 'Socket - OzonePurifier This month’s consumption',
  'sensor.light_air_base_filter_power': 'Kitchen ambient light Putere',
};

beforeEach(() => {
  clearEnergyStatisticsCache();
  window.localStorage.clear();
});

afterEach(() => {
  setEnergyAnomalies(null);
});

describe('the unusual-use check', () => {
  it('finds a day far above the usual weekday from the plugs, and a light on all day', async () => {
    const ha = createFakeEnergyHa({
      now: NOW,
      series: {
        // 1 kWh a day on the ozone purifier; today (a Wednesday) already 2.5.
        'sensor.socket_ozonepurifier_this_month_s_consumption': (start, period) =>
          period === 'day' ? { change: start === TODAY ? 2.5 : 1 } : { change: 0.04 },
        // The kitchen light: 18 W for 3 hours every evening, all morning today.
        'sensor.light_air_base_filter_power': (start, period) => {
          if (period !== 'hour') return { mean: 2 };
          const hour = new Date(start).getHours();
          if (start >= TODAY) return { mean: 18 };
          return { mean: hour >= 18 && hour < 21 ? 18 : 0 };
        },
      },
    });
    const result = await checkEnergyAnomalies({ callApi: ha.callApi, cards: CARDS, entityNames: NAMES, now: NOW });
    expect(result?.highDay).toMatchObject({ dayStart: TODAY, isToday: true, baselineKWh: expect.closeTo(1 + 0.048) });
    expect(result?.longRun).toMatchObject({
      name: 'Kitchen ambient light Putere',
      entityId: 'sensor.light_air_base_filter_power',
      hoursToday: 14,
      typicalHours: 3,
    });
    const queries = ha.calls.filter((call) => call.type === 'recorder/statistics_during_period');
    expect(queries.map((query) => query.period)).toEqual(['day', 'hour']);
    expect(at(queries, 0).start_time).toBe(new Date(addLocalDays(TODAY, -57)).toISOString());
  });

  it('finds nothing on an ordinary day, and nothing at all without statistics', async () => {
    const quiet = createFakeEnergyHa({
      now: NOW,
      series: { 'sensor.socket_ozonepurifier_this_month_s_consumption': () => ({ change: 0.005 }) },
    });
    const result = await checkEnergyAnomalies({ callApi: quiet.callApi, cards: CARDS, entityNames: NAMES, now: NOW });
    expect(result).toMatchObject({ highDay: null, longRun: null, computedAt: NOW });

    clearEnergyStatisticsCache();
    const old = createFakeEnergyHa({ now: NOW, series: {} });
    const refusing = async (message: Record<string, unknown>) => {
      if (String(message.type).startsWith('energy/') || String(message.type).startsWith('recorder/')) {
        throw new Error('call-api message not allowed.');
      }
      return old.callApi(message);
    };
    expect(await checkEnergyAnomalies({ callApi: refusing, cards: CARDS, entityNames: NAMES, now: NOW })).toBeNull();
  });
});

describe('the Activity inbox item', () => {
  const highDay = { dayStart: TODAY, kWh: 7.5, baselineKWh: 4, ratio: 1.875, samples: 8, isToday: true };
  const longRun = {
    deviceId: 'air-filter',
    name: 'Kitchen light',
    entityId: 'sensor.light_air_base_filter_power',
    hoursToday: 9,
    typicalHours: 2,
    baselineDays: 28,
  };

  it('is one energy item, the day first, with an id that carries the day', () => {
    const items = buildEnergyAttentionItems({ computedAt: NOW, highDay, longRun }, 'en');
    expect(items).toEqual([
      {
        id: 'energy:day-2026-09-30',
        severity: 'info',
        category: 'energy',
        title: 'Energy use today is above usual',
        description: '7.50 kWh; the same weekday usually uses 4.00 kWh',
        value: 7.5,
        route: '/consumi',
      },
    ]);
    expect(at(buildEnergyAttentionItems({ computedAt: NOW, highDay: { ...highDay, isToday: false }, longRun: null }, 'ro'), 0).title).toBe(
      'Consumul de energie de ieri a fost peste obișnuit',
    );
  });

  it('names a device that stays on, and opens its power sensor', () => {
    const [item] = buildEnergyAttentionItems({ computedAt: NOW, highDay: null, longRun }, 'en');
    expect(item).toMatchObject({
      id: 'energy:run-2026-09-30-sensor.light_air_base_filter_power',
      category: 'energy',
      title: 'Kitchen light has been on longer than usual',
      description: 'On for 9 hours today, usually 2 hours',
      entityId: 'sensor.light_air_base_filter_power',
    });
    expect(buildEnergyAttentionItems(null, 'en')).toEqual([]);
    expect(buildEnergyAttentionItems({ computedAt: NOW, highDay: null, longRun: null }, 'en')).toEqual([]);
  });
});

describe('the stored result', () => {
  it('keeps a result of today for three hours, across a reload', () => {
    const anomalies: EnergyAnomalies = { computedAt: NOW, highDay: null, longRun: null };
    setEnergyAnomalies(anomalies);
    expect(getEnergyAnomaliesSnapshot()).toBe(anomalies);
    const stored = JSON.parse(window.localStorage.getItem(ENERGY_ANOMALIES_STORAGE_KEY) ?? 'null');
    expect(parseStoredEnergyAnomalies(stored, NOW + 60_000)).toEqual(anomalies);
    expect(parseStoredEnergyAnomalies(stored, NOW + 4 * 60 * 60_000)).toBeNull();
    // Yesterday's result describes a day that is over.
    expect(parseStoredEnergyAnomalies({ ...stored, computedAt: TODAY - 60_000 }, TODAY + 60_000)).toBeNull();
    expect(parseStoredEnergyAnomalies({ computedAt: 'soon' }, NOW)).toBeNull();
  });
});
