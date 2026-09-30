/**
 * Unusual energy use, found in Home Assistant's statistics and shown twice:
 * on the Consumption page and as one item in the Activity inbox.
 *
 * The check runs in the background (useEnergyAttentionWatcher) about once an
 * hour. Its last result is kept in this browser for a few hours so the inbox
 * does not lose the item, or a snooze on it, while a reload fetches again.
 */
import { useSyncExternalStore } from 'react';
import type { HomeAttentionItem } from '../components/homeAttention/homeAttentionEngine';
import { formatNumberForLocale, translateForLocale, type AppLocale } from '../i18n/I18nProvider';
import type { DashboardHaApiCaller } from './haDashboardConfigurationRepository';
import { fetchEnergySetup, fetchStatistics } from './energyStatisticsClient';
import {
  addLocalDays,
  dailyTotals,
  detectHighUsageDay,
  detectLongRunningDevice,
  hasEnergySeries,
  HIGH_USAGE_RULE,
  LONG_RUN_RULE,
  powerPointsFromRows,
  resolveEnergySources,
  sourceStatisticIds,
  startOfLocalDay,
  type EnergyCardInput,
  type HighUsageDay,
  type LongRunningDevice,
} from './energyInsightsModel';

export type EnergyAnomalies = {
  computedAt: number;
  highDay: HighUsageDay | null;
  longRun: LongRunningDevice | null;
};

export const ENERGY_ANOMALIES_STORAGE_KEY = 'ha.dashboard.energy.anomalies.v1';
// Past this age a stored result is stale: the next check replaces it anyway.
const STORED_RESULT_MAX_AGE_MS = 3 * 60 * 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseHighDay(value: unknown): HighUsageDay | null {
  if (!isRecord(value)) return null;
  const { dayStart, kWh, baselineKWh, ratio, samples, isToday } = value;
  if (!finite(dayStart) || !finite(kWh) || !finite(baselineKWh) || !finite(samples) || typeof isToday !== 'boolean') {
    return null;
  }
  return {
    dayStart,
    kWh,
    baselineKWh,
    ratio: finite(ratio) ? ratio : Number.POSITIVE_INFINITY,
    samples,
    isToday,
  };
}

function parseLongRun(value: unknown): LongRunningDevice | null {
  if (!isRecord(value)) return null;
  const { deviceId, name, entityId, hoursToday, typicalHours, baselineDays } = value;
  if (typeof deviceId !== 'string' || typeof name !== 'string' || typeof entityId !== 'string') return null;
  if (!finite(hoursToday) || !finite(typicalHours) || !finite(baselineDays)) return null;
  return { deviceId, name, entityId, hoursToday, typicalHours, baselineDays };
}

export function parseStoredEnergyAnomalies(value: unknown, now = Date.now()): EnergyAnomalies | null {
  if (!isRecord(value) || !finite(value.computedAt)) return null;
  if (now - value.computedAt > STORED_RESULT_MAX_AGE_MS || value.computedAt > now + 60_000) return null;
  // A result from another day describes a day that is over.
  if (startOfLocalDay(value.computedAt) !== startOfLocalDay(now)) return null;
  return { computedAt: value.computedAt, highDay: parseHighDay(value.highDay), longRun: parseLongRun(value.longRun) };
}

function readStored(): EnergyAnomalies | null {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(ENERGY_ANOMALIES_STORAGE_KEY);
    return raw ? parseStoredEnergyAnomalies(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeStored(value: EnergyAnomalies | null) {
  try {
    if (typeof window === 'undefined') return;
    if (value === null) window.localStorage.removeItem(ENERGY_ANOMALIES_STORAGE_KEY);
    else window.localStorage.setItem(ENERGY_ANOMALIES_STORAGE_KEY, JSON.stringify(value));
  } catch (error) {
    // Only the carry-over across reloads is lost; the next check finds it again.
    console.warn('[CasaUI:energy] the unusual-use result could not be stored', error);
  }
}

let snapshot: EnergyAnomalies | null | undefined;
const listeners = new Set<() => void>();

export function getEnergyAnomaliesSnapshot(): EnergyAnomalies | null {
  if (snapshot === undefined) snapshot = readStored();
  return snapshot;
}

export function setEnergyAnomalies(next: EnergyAnomalies | null) {
  snapshot = next;
  writeStored(next);
  listeners.forEach((listener) => listener());
}

export function subscribeEnergyAnomalies(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useEnergyAnomalies() {
  return useSyncExternalStore(subscribeEnergyAnomalies, getEnergyAnomaliesSnapshot, getEnergyAnomaliesSnapshot);
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

export type EnergyAnomalyCheckInput = {
  callApi: DashboardHaApiCaller;
  cards: readonly EnergyCardInput[];
  entityNames: Readonly<Record<string, string>>;
  now?: number;
};

/**
 * Daily totals for the last eight weeks and hourly power for the last four,
 * then the two rules of energyInsightsModel. Null when nothing can be read.
 */
export async function checkEnergyAnomalies({
  callApi,
  cards,
  entityNames,
  now = Date.now(),
}: EnergyAnomalyCheckInput): Promise<EnergyAnomalies | null> {
  const setup = await fetchEnergySetup(callApi, now);
  if (setup.status !== 'ready') return null;
  const sources = resolveEnergySources({
    prefs: setup.prefs,
    costSensors: setup.costSensors,
    cards,
    metadata: setup.metadata,
    entityNames,
  });
  const today = startOfLocalDay(now);
  let highDay: HighUsageDay | null = null;
  if (hasEnergySeries(sources)) {
    const dayRows = await fetchStatistics(
      callApi,
      {
        start: addLocalDays(today, -7 * HIGH_USAGE_RULE.weeks - 1),
        end: addLocalDays(today, 1),
        statisticIds: sourceStatisticIds(sources, false),
        period: 'day',
      },
      now,
    );
    highDay = detectHighUsageDay(dailyTotals(sources, dayRows, now), now);
  }

  const powered = sources.devices.filter((device) => device.powerStatisticId !== null);
  let longRun: LongRunningDevice | null = null;
  if (powered.length > 0) {
    const powerRows = await fetchStatistics(
      callApi,
      {
        start: addLocalDays(today, -LONG_RUN_RULE.baselineDays),
        end: addLocalDays(today, 1),
        statisticIds: powered.map((device) => device.powerStatisticId as string),
        period: 'hour',
      },
      now,
    );
    longRun = detectLongRunningDevice(
      powered.map((device) => ({
        deviceId: device.id,
        name: device.name,
        entityId: device.powerStatisticId as string,
        points: powerPointsFromRows(powerRows[device.powerStatisticId as string]),
      })),
      now,
    );
  }
  return { computedAt: now, highDay, longRun };
}

// ---------------------------------------------------------------------------
// The Activity inbox item
// ---------------------------------------------------------------------------

function localDateKey(timestamp: number) {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function formatKWhForLocale(locale: AppLocale, kWh: number) {
  const digits = kWh < 10 ? 2 : 1;
  return `${formatNumberForLocale(locale, kWh, { minimumFractionDigits: digits, maximumFractionDigits: digits })} kWh`;
}

function formatHoursForLocale(locale: AppLocale, hours: number) {
  return formatNumberForLocale(locale, hours, { style: 'unit', unit: 'hour', unitDisplay: 'long', maximumFractionDigits: 1 });
}

/**
 * At most one item: a day above usual first, else a device on for longer than
 * usual. Ids carry the day, so ignoring today's item does not mute tomorrow's.
 */
export function buildEnergyAttentionItems(anomalies: EnergyAnomalies | null, locale: AppLocale): HomeAttentionItem[] {
  if (!anomalies) return [];
  const t = (key: Parameters<typeof translateForLocale>[1], parameters?: Parameters<typeof translateForLocale>[2]) =>
    translateForLocale(locale, key, parameters);
  if (anomalies.highDay) {
    const day = anomalies.highDay;
    return [
      {
        id: `energy:day-${localDateKey(day.dayStart)}`,
        severity: 'info',
        category: 'energy',
        title: day.isToday ? t('attention.energy.highTodayTitle') : t('attention.energy.highYesterdayTitle'),
        description: t('attention.energy.highDescription', {
          used: formatKWhForLocale(locale, day.kWh),
          usual: formatKWhForLocale(locale, day.baselineKWh),
        }),
        value: day.kWh,
        // Open leads to the Consumption page, where the day is explained.
        route: '/consumi',
      },
    ];
  }
  if (anomalies.longRun) {
    const device = anomalies.longRun;
    return [
      {
        id: `energy:run-${localDateKey(anomalies.computedAt)}-${device.entityId}`,
        severity: 'info',
        category: 'energy',
        title: t('attention.energy.longRunTitle', { name: device.name }),
        description: t('attention.energy.longRunDescription', {
          hours: formatHoursForLocale(locale, device.hoursToday),
          usual: formatHoursForLocale(locale, device.typicalHours),
        }),
        entityId: device.entityId,
        value: device.hoursToday,
      },
    ];
  }
  return [];
}
