/**
 * The energy insights, computed from Home Assistant's long-term statistics.
 * Pure functions only: the hooks fetch, these modules add up.
 *
 * The model is split by step: energyCalendar (the local calendar and the
 * window of each period), energySources (where the numbers come from),
 * energyPoints (rows turned into kWh), energyCost (what they cost),
 * energyUnusualUse (the two rules for unusual use) and this module, which puts
 * them together into the report of one period.
 */
import {
  addLocalMonths,
  HOUR_MS,
  listBuckets,
  startOfLocalHour,
  type EnergyPeriodWindow,
  type TimeRange,
} from './energyCalendar';
import { costPoints, type EnergyCostBasis } from './energyCost';
import { consumptionPoints, devicePoints, solarPoints, type EnergyPoints } from './energyPoints';
import type { EnergySources } from './energySources';
import type { StatisticRowsById } from './energyStatisticsProtocol';

export type EnergyBucket = {
  start: number;
  end: number;
  kWh: number | null;
  cost: number | null;
  state: 'past' | 'current' | 'future';
};

export type EnergyDeviceShare = {
  id: string;
  name: string;
  kWh: number;
  /** Of the period's total, 0-1; null when the total is zero or unknown. */
  share: number | null;
  estimated: boolean;
};

export type EnergyAmount = { kWh: number; cost: number | null };

export type EnergyPeriodReport = {
  window: EnergyPeriodWindow;
  buckets: EnergyBucket[];
  hasData: boolean;
  totalKWh: number | null;
  /** Energy only, without the monthly fee. */
  energyCost: number | null;
  /** The fixed fee counted in totalCost (month: one, year: one per month begun). */
  fixedFee: number | null;
  totalCost: number | null;
  costSource: EnergyCostBasis['source'];
  /** The day/night split of a monthly total is an estimate. */
  costEstimated: boolean;
  solarKWh: number | null;
  /** The previous period up to the same point, like for like. */
  previousToDate: EnergyAmount | null;
  previousTotal: EnergyAmount | null;
  /** The same month last year, up to the same point. */
  lastYearToDate: EnergyAmount | null;
  devices: EnergyDeviceShare[];
  /** Grid consumption not explained by the devices (Energy dashboard only). */
  untrackedKWh: number | null;
  /** Some device totals come from power, not from an energy counter. */
  hasEstimatedDevices: boolean;
};

/**
 * The sum of the points in a range. With `limit`, only the part of the range
 * before `range.start + limit` counts, a bucket straddling it in proportion
 * to the time before the limit.
 */
export function sumPoints(
  points: EnergyPoints,
  range: TimeRange,
  fetch: 'hour' | 'month',
  limit?: number,
): number | null {
  let total = 0;
  let found = false;
  for (const [start, value] of points) {
    if (start < range.start || start >= range.end) continue;
    found = true;
    if (limit === undefined) {
      total += value;
      continue;
    }
    const offset = start - range.start;
    const duration = fetch === 'hour' ? HOUR_MS : addLocalMonths(start, 1) - start;
    const fraction = Math.min(1, Math.max(0, (limit - offset) / duration));
    total += value * fraction;
  }
  return found ? total : null;
}

function amountIn(
  consumption: EnergyPoints,
  cost: EnergyPoints | null,
  range: TimeRange,
  fetch: 'hour' | 'month',
  limit?: number,
): EnergyAmount | null {
  const kWh = sumPoints(consumption, range, fetch, limit);
  if (kWh === null) return null;
  return { kWh, cost: cost ? sumPoints(cost, range, fetch, limit) ?? 0 : null };
}

function monthsBegun(range: TimeRange, now: number) {
  return listBuckets(range, 'month').filter((month) => month.start <= now).length;
}

export type BuildEnergyReportInput = {
  window: EnergyPeriodWindow;
  sources: EnergySources;
  /** Rows covering previous.start to current.end, at window.fetch. */
  rows: StatisticRowsById;
  /** Hourly rows of window.lastYear, when there is one. */
  lastYearRows?: StatisticRowsById | null;
  cost: EnergyCostBasis;
  now: number;
};

export function buildEnergyPeriodReport({
  window,
  sources,
  rows,
  lastYearRows,
  cost,
  now,
}: BuildEnergyReportInput): EnergyPeriodReport {
  const { current, previous, fetch } = window;
  const consumption = consumptionPoints(sources, rows, now);
  const costs = costPoints(cost, sources, rows, fetch, now);
  // Home Assistant compiles an hour once it is over, so the current period is
  // known up to the start of this hour; the previous one is cut there too.
  const comparableElapsed = Math.max(0, Math.min(startOfLocalHour(now), current.end) - current.start);

  const buckets: EnergyBucket[] = listBuckets(current, window.bucket).map((bucket) => {
    const kWh = sumPoints(consumption, bucket, fetch);
    const bucketCost = costs ? sumPoints(costs, bucket, fetch) : null;
    const state = bucket.start > now ? 'future' : bucket.end > now ? 'current' : 'past';
    return { ...bucket, kWh, cost: kWh === null ? null : bucketCost ?? (costs ? 0 : null), state };
  });

  const totalKWh = sumPoints(consumption, current, fetch);
  const energyCost = costs && totalKWh !== null ? sumPoints(costs, current, fetch) ?? 0 : null;
  let fixedFee: number | null = null;
  if (cost.source === 'tariff' && cost.tariff.monthlyFee !== null) {
    if (window.kind === 'month') fixedFee = cost.tariff.monthlyFee;
    if (window.kind === 'year') fixedFee = cost.tariff.monthlyFee * monthsBegun(current, now);
  }
  const totalCost = energyCost === null ? null : energyCost + (fixedFee ?? 0);

  const previousToDate = amountIn(consumption, costs, previous, fetch, comparableElapsed);
  const previousTotal = amountIn(consumption, costs, previous, fetch);
  let lastYearToDate: EnergyAmount | null = null;
  if (window.lastYear && lastYearRows) {
    const lastYearConsumption = consumptionPoints(sources, lastYearRows, now);
    const lastYearCosts = costPoints(cost, sources, lastYearRows, 'hour', now);
    lastYearToDate = amountIn(lastYearConsumption, lastYearCosts, window.lastYear, 'hour', comparableElapsed);
  }

  const devices: EnergyDeviceShare[] = [];
  let countedDevicesKWh = 0;
  for (const device of sources.devices) {
    if (!device.series) continue;
    const kWh = sumPoints(devicePoints(device, rows, now), current, fetch);
    if (kWh === null) continue;
    if (device.countsInTotal) countedDevicesKWh += kWh;
    devices.push({
      id: device.id,
      name: device.name,
      kWh,
      share: totalKWh !== null && totalKWh > 0 ? Math.min(1, kWh / totalKWh) : null,
      estimated: device.series.kind === 'power',
    });
  }
  devices.sort((left, right) => right.kWh - left.kWh);

  const solar = solarPoints(sources, rows, now);
  return {
    window,
    buckets,
    hasData: totalKWh !== null,
    totalKWh,
    energyCost,
    fixedFee: energyCost === null ? null : fixedFee,
    totalCost,
    costSource: costs ? cost.source : 'none',
    costEstimated: costs !== null && cost.source === 'tariff' && cost.tariff.night !== null && fetch === 'month',
    solarKWh: solar ? sumPoints(solar, current, fetch) : null,
    previousToDate,
    previousTotal,
    lastYearToDate,
    devices,
    untrackedKWh:
      sources.grid && totalKWh !== null && devices.length > 0 ? Math.max(0, totalKWh - countedDevicesKWh) : null,
    hasEstimatedDevices: devices.some((device) => device.estimated),
  };
}

/** Relative change, e.g. 0.25 for a quarter more. Null when there is nothing to compare with. */
export function relativeChange(current: number | null, reference: number | null | undefined) {
  if (current === null || reference === null || reference === undefined || reference <= 0) return null;
  return (current - reference) / reference;
}
