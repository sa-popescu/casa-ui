/**
 * The energy insights, computed from Home Assistant's long-term statistics.
 * Pure functions only: the hooks fetch, this module adds up.
 *
 * Where the numbers come from, in order of preference:
 * 1. the Energy dashboard (energy/get_prefs): the grid meter, solar, batteries
 *    and the individual devices the owner set up there;
 * 2. otherwise the plugs configured on the Consumption page: each plug's
 *    energy counter when it keeps statistics, else its power sensor's hourly
 *    mean turned into energy (W x h). Those are marked as estimated.
 *
 * Time is the browser's local time. Home Assistant aligns daily and monthly
 * statistics to its own time zone; the two are the same on a home's own
 * devices, and every bucket here is keyed by the local start of its row.
 */
import {
  STATISTICS_UNITS,
  type EnergyPrefs,
  type StatisticMetadata,
  type StatisticRow,
  type StatisticRowsById,
} from './energyStatisticsProtocol';
import { isNightHour, nightHoursPerDay, priceForHour, type EnergyTariff } from './energyTariff';

export const HOUR_MS = 3_600_000;

export type EnergyPeriodKind = 'today' | 'week' | 'month' | 'year';
export type EnergyBucketSize = 'hour' | 'day' | 'month';
export type TimeRange = { start: number; end: number };

// ---------------------------------------------------------------------------
// Local calendar
// ---------------------------------------------------------------------------

export function startOfLocalHour(timestamp: number) {
  const date = new Date(timestamp);
  date.setMinutes(0, 0, 0);
  return date.getTime();
}

export function startOfLocalDay(timestamp: number) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function addLocalDays(timestamp: number, days: number) {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Weeks start on Monday, as they do in every language Casa UI speaks. */
export function startOfLocalWeek(timestamp: number) {
  const day = startOfLocalDay(timestamp);
  const mondayOffset = (new Date(day).getDay() + 6) % 7;
  return addLocalDays(day, -mondayOffset);
}

export function startOfLocalMonth(timestamp: number) {
  const date = new Date(timestamp);
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** For the first of a month only, so no month overflows into the next. */
export function addLocalMonths(monthStart: number, months: number) {
  const date = new Date(monthStart);
  date.setMonth(date.getMonth() + months, 1);
  return date.getTime();
}

export function startOfLocalYear(timestamp: number) {
  const date = new Date(timestamp);
  date.setMonth(0, 1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export type EnergyPeriodWindow = {
  kind: EnergyPeriodKind;
  current: TimeRange;
  previous: TimeRange;
  /** The same month a year earlier, for the month view only. */
  lastYear: TimeRange | null;
  /** The chart's bars. */
  bucket: EnergyBucketSize;
  /** What is asked of Home Assistant: hours (exact tariff split) or months. */
  fetch: 'hour' | 'month';
};

export function resolveEnergyPeriodWindow(kind: EnergyPeriodKind, now: number): EnergyPeriodWindow {
  if (kind === 'today') {
    const start = startOfLocalDay(now);
    return {
      kind,
      current: { start, end: addLocalDays(start, 1) },
      previous: { start: addLocalDays(start, -1), end: start },
      lastYear: null,
      bucket: 'hour',
      fetch: 'hour',
    };
  }
  if (kind === 'week') {
    const start = startOfLocalWeek(now);
    return {
      kind,
      current: { start, end: addLocalDays(start, 7) },
      previous: { start: addLocalDays(start, -7), end: start },
      lastYear: null,
      bucket: 'day',
      fetch: 'hour',
    };
  }
  if (kind === 'month') {
    const start = startOfLocalMonth(now);
    return {
      kind,
      current: { start, end: addLocalMonths(start, 1) },
      previous: { start: addLocalMonths(start, -1), end: start },
      lastYear: { start: addLocalMonths(start, -12), end: addLocalMonths(start, -11) },
      bucket: 'day',
      fetch: 'hour',
    };
  }
  const start = startOfLocalYear(now);
  return {
    kind,
    current: { start, end: addLocalMonths(start, 12) },
    previous: { start: addLocalMonths(start, -12), end: start },
    lastYear: null,
    bucket: 'month',
    fetch: 'month',
  };
}

export function bucketStartFor(timestamp: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') return startOfLocalHour(timestamp);
  if (bucket === 'day') return startOfLocalDay(timestamp);
  return startOfLocalMonth(timestamp);
}

function nextBucketStart(start: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') return start + HOUR_MS;
  if (bucket === 'day') return addLocalDays(start, 1);
  return addLocalMonths(start, 1);
}

/** Every bar of a range, including those still in the future. */
export function listBuckets(range: TimeRange, bucket: EnergyBucketSize): TimeRange[] {
  const buckets: TimeRange[] = [];
  let start = range.start;
  // 800 bounds the loop whatever the input: a month of hours is 745.
  while (start < range.end && buckets.length < 800) {
    const end = Math.min(nextBucketStart(start, bucket), range.end);
    buckets.push({ start, end });
    start = end;
  }
  return buckets;
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

export type EnergySeriesKind = 'energy' | 'power';
export type EnergySeriesRef = { statisticId: string; kind: EnergySeriesKind };

export type EnergyDeviceSource = {
  id: string;
  name: string;
  /** Where its energy comes from; null when nothing it has keeps statistics. */
  series: EnergySeriesRef | null;
  /** A power statistic (hourly means), for "on longer than usual". */
  powerStatisticId: string | null;
  /** A live power sensor, for "right now". */
  powerEntityId: string | null;
  /** False for an Energy dashboard device that is part of another one. */
  countsInTotal: boolean;
};

export type EnergySources = {
  mode: 'energy_dashboard' | 'devices';
  /** The house meter; null means the total is the sum of the devices. */
  grid: {
    imports: string[];
    exports: string[];
    solar: string[];
    batteryOut: string[];
    batteryIn: string[];
  } | null;
  /** The Energy dashboard's own cost statistics, one per grid import, or empty. */
  costStatisticIds: string[];
  devices: EnergyDeviceSource[];
  /** Grid power meters from the Energy dashboard, for "right now". */
  housePowerEntityIds: string[];
};

/** The part of a Consumption card the energy insights read. */
export type EnergyCardInput = {
  id: string;
  label: string;
  powerEntityId: string;
  todayEnergyEntityId: string;
  monthEnergyEntityId: string;
};

export type ResolveEnergySourcesInput = {
  prefs: EnergyPrefs | null;
  costSensors: Record<string, string>;
  cards: readonly EnergyCardInput[];
  /** null when Home Assistant could not list its statistics: the cards are trusted as configured. */
  metadata: readonly StatisticMetadata[] | null;
  /** friendly_name by entity id, and which entities exist at all. */
  entityNames: Readonly<Record<string, string>>;
};

function metadataIndex(metadata: readonly StatisticMetadata[] | null) {
  return metadata ? new Map(metadata.map((entry) => [entry.statisticId, entry])) : null;
}

function makeStatisticChecks(index: Map<string, StatisticMetadata> | null) {
  const isEnergy = (id: string) => {
    if (!id) return false;
    if (!index) return true;
    const entry = index.get(id);
    if (!entry || !entry.hasSum) return false;
    return entry.unitClass === 'energy' || (entry.unit !== null && STATISTICS_UNITS.energy.includes(entry.unit));
  };
  const isPower = (id: string) => {
    if (!id) return false;
    if (!index) return true;
    const entry = index.get(id);
    if (!entry || !entry.hasMean) return false;
    return entry.unitClass === 'power' || (entry.unit !== null && STATISTICS_UNITS.power.includes(entry.unit));
  };
  return { isEnergy, isPower };
}

function cardDevices(
  cards: readonly EnergyCardInput[],
  checks: ReturnType<typeof makeStatisticChecks>,
  entityNames: Readonly<Record<string, string>>,
): EnergyDeviceSource[] {
  const devices: EnergyDeviceSource[] = [];
  for (const card of cards) {
    const power = card.powerEntityId.trim();
    // The month counter first: it resets less often than the daily one.
    const energyId = [card.monthEnergyEntityId.trim(), card.todayEnergyEntityId.trim()].find(checks.isEnergy) ?? '';
    const powerIsStatistic = checks.isPower(power);
    const series: EnergySeriesRef | null = energyId
      ? { statisticId: energyId, kind: 'energy' }
      : powerIsStatistic
        ? { statisticId: power, kind: 'power' }
        : null;
    const ownIds = [power, card.todayEnergyEntityId.trim(), card.monthEnergyEntityId.trim()].filter(Boolean);
    const exists = ownIds.some((id) => id in entityNames);
    if (!series && !exists) continue;
    const name =
      card.label.trim() ||
      ownIds.map((id) => entityNames[id]).find((value) => typeof value === 'string' && value.trim()) ||
      ownIds[0] ||
      card.id;
    devices.push({
      id: card.id,
      name,
      series,
      powerStatisticId: powerIsStatistic ? power : null,
      powerEntityId: power || null,
      countsInTotal: true,
    });
  }
  return devices;
}

export function resolveEnergySources({
  prefs,
  costSensors,
  cards,
  metadata,
  entityNames,
}: ResolveEnergySourcesInput): EnergySources {
  const index = metadataIndex(metadata);
  const checks = makeStatisticChecks(index);
  const fromCards = cardDevices(cards, checks, entityNames);
  if (!prefs) {
    return { mode: 'devices', grid: null, costStatisticIds: [], devices: fromCards, housePowerEntityIds: [] };
  }

  const imports = prefs.gridImports.map((flow) => flow.statEnergyFrom);
  const hasMeter = imports.length > 0 || prefs.solar.length > 0 || prefs.batteryOut.length > 0;
  const costIds = prefs.gridImports.map((flow) => flow.statCost ?? costSensors[flow.statEnergyFrom] ?? null);
  const prefsDevices: EnergyDeviceSource[] = prefs.devices.map((device) => ({
    id: device.statConsumption,
    name:
      device.name ??
      entityNames[device.statConsumption] ??
      index?.get(device.statConsumption)?.name ??
      device.statConsumption,
    series: { statisticId: device.statConsumption, kind: 'energy' },
    powerStatisticId: device.statRate && checks.isPower(device.statRate) ? device.statRate : null,
    powerEntityId: device.statRate,
    countsInTotal: device.includedInStat === null,
  }));
  return {
    mode: 'energy_dashboard',
    grid: hasMeter
      ? {
          imports,
          exports: prefs.gridExports,
          solar: prefs.solar,
          batteryOut: prefs.batteryOut,
          batteryIn: prefs.batteryIn,
        }
      : null,
    // A cost for some imports only would understate the bill, so it is all or nothing.
    costStatisticIds: costIds.length > 0 && costIds.every(Boolean) ? (costIds as string[]) : [],
    // An Energy dashboard without individual devices still has the plugs.
    devices: prefsDevices.length > 0 ? prefsDevices : fromCards,
    housePowerEntityIds: prefs.gridPower,
  };
}

/** Every statistic a report of these sources reads. */
export function sourceStatisticIds(sources: EnergySources, includeCosts: boolean) {
  const ids = new Set<string>();
  if (sources.grid) {
    for (const list of Object.values(sources.grid)) list.forEach((id) => ids.add(id));
  }
  for (const device of sources.devices) {
    if (device.series) ids.add(device.series.statisticId);
  }
  if (includeCosts) sources.costStatisticIds.forEach((id) => ids.add(id));
  return [...ids].sort();
}

export function hasEnergySeries(sources: EnergySources) {
  return sources.grid !== null || sources.devices.some((device) => device.series !== null);
}

// ---------------------------------------------------------------------------
// Points: kWh (or money) keyed by the start of each statistics row
// ---------------------------------------------------------------------------

export type EnergyPoints = Map<number, number>;

/**
 * kWh of one row. An energy statistic's change is used as is (negative
 * changes, a meter swapped or reset badly, count as nothing). A power mean is
 * energy only over the hours that are complete: today's daily row covers the
 * hours so far, not the whole day.
 */
export function rowKWh(row: StatisticRow, kind: EnergySeriesKind, now: number): number | null {
  if (kind === 'energy') {
    return row.change === null ? null : Math.max(0, row.change);
  }
  if (row.mean === null) return null;
  const hours = (Math.min(row.end, startOfLocalHour(now)) - row.start) / HOUR_MS;
  if (hours <= 0) return null;
  return Math.max(0, (row.mean * hours) / 1000);
}

export function seriesPoints(rows: readonly StatisticRow[] | undefined, kind: EnergySeriesKind, now: number) {
  const points: EnergyPoints = new Map();
  for (const row of rows ?? []) {
    const value = rowKWh(row, kind, now);
    if (value === null) continue;
    points.set(row.start, (points.get(row.start) ?? 0) + value);
  }
  return points;
}

/** Raw sums of a money statistic (a cost sensor's change). */
function changePoints(rows: readonly StatisticRow[] | undefined) {
  const points: EnergyPoints = new Map();
  for (const row of rows ?? []) {
    if (row.change === null) continue;
    points.set(row.start, (points.get(row.start) ?? 0) + row.change);
  }
  return points;
}

function combine(parts: Array<{ points: EnergyPoints; sign: 1 | -1 }>, clampAtZero: boolean) {
  const result: EnergyPoints = new Map();
  for (const { points, sign } of parts) {
    for (const [start, value] of points) {
      result.set(start, (result.get(start) ?? 0) + sign * value);
    }
  }
  if (clampAtZero) {
    for (const [start, value] of result) result.set(start, Math.max(0, value));
  }
  return result;
}

function energyPointsOf(ids: readonly string[], rows: StatisticRowsById, now: number) {
  return ids.map((id) => seriesPoints(rows[id], 'energy', now));
}

export function devicePoints(device: EnergyDeviceSource, rows: StatisticRowsById, now: number) {
  return device.series ? seriesPoints(rows[device.series.statisticId], device.series.kind, now) : new Map<number, number>();
}

/** What the house used: grid in + solar + battery out - grid out - battery in; else the devices. */
export function consumptionPoints(sources: EnergySources, rows: StatisticRowsById, now: number): EnergyPoints {
  if (sources.grid) {
    const grid = sources.grid;
    return combine(
      [
        ...energyPointsOf(grid.imports, rows, now).map((points) => ({ points, sign: 1 as const })),
        ...energyPointsOf(grid.solar, rows, now).map((points) => ({ points, sign: 1 as const })),
        ...energyPointsOf(grid.batteryOut, rows, now).map((points) => ({ points, sign: 1 as const })),
        ...energyPointsOf(grid.exports, rows, now).map((points) => ({ points, sign: -1 as const })),
        ...energyPointsOf(grid.batteryIn, rows, now).map((points) => ({ points, sign: -1 as const })),
      ],
      true,
    );
  }
  return combine(
    sources.devices
      .filter((device) => device.countsInTotal)
      .map((device) => ({ points: devicePoints(device, rows, now), sign: 1 as const })),
    false,
  );
}

/** What a tariff applies to: energy bought from the grid, or what the devices used. */
export function billablePoints(sources: EnergySources, rows: StatisticRowsById, now: number): EnergyPoints {
  if (sources.grid && sources.grid.imports.length > 0) {
    return combine(
      energyPointsOf(sources.grid.imports, rows, now).map((points) => ({ points, sign: 1 as const })),
      false,
    );
  }
  if (sources.grid) return new Map();
  return consumptionPoints(sources, rows, now);
}

function solarPoints(sources: EnergySources, rows: StatisticRowsById, now: number) {
  if (!sources.grid || sources.grid.solar.length === 0) return null;
  return combine(
    energyPointsOf(sources.grid.solar, rows, now).map((points) => ({ points, sign: 1 as const })),
    false,
  );
}

// ---------------------------------------------------------------------------
// Cost
// ---------------------------------------------------------------------------

export type EnergyCostBasis =
  | {
      source: 'tariff';
      tariff: EnergyTariff;
      /**
       * The share of energy bought at night, measured on recent hours. Used
       * only where Home Assistant is asked for months (the year view).
       */
      nightShare: number | null;
    }
  | { source: 'energy_dashboard' }
  | { source: 'none' };

/**
 * The share of billable energy used during the night window, from hourly
 * points. Null without any energy in them.
 */
export function measureNightShare(points: EnergyPoints, tariff: EnergyTariff): number | null {
  if (!tariff.night) return null;
  let night = 0;
  let total = 0;
  for (const [start, value] of points) {
    total += value;
    if (isNightHour(tariff.night, new Date(start).getHours())) night += value;
  }
  return total > 0 ? night / total : null;
}

/** The average price of a kWh when only a month's total is known. */
export function blendedPrice(tariff: EnergyTariff, nightShare: number | null) {
  if (!tariff.night) return tariff.dayPrice;
  // Without a measured share, energy is assumed spread evenly over the day.
  const share = nightShare ?? nightHoursPerDay(tariff.night) / 24;
  return tariff.dayPrice * (1 - share) + tariff.night.price * share;
}

function costPoints(
  basis: EnergyCostBasis,
  sources: EnergySources,
  rows: StatisticRowsById,
  fetch: 'hour' | 'month',
  now: number,
): EnergyPoints | null {
  if (basis.source === 'none') return null;
  if (basis.source === 'energy_dashboard') {
    if (sources.costStatisticIds.length === 0) return null;
    return combine(
      sources.costStatisticIds.map((id) => ({ points: changePoints(rows[id]), sign: 1 as const })),
      false,
    );
  }
  const billable = billablePoints(sources, rows, now);
  const result: EnergyPoints = new Map();
  const monthPrice = blendedPrice(basis.tariff, basis.nightShare);
  for (const [start, kWh] of billable) {
    const price = fetch === 'hour' ? priceForHour(basis.tariff, new Date(start).getHours()) : monthPrice;
    result.set(start, kWh * price);
  }
  return result;
}

// ---------------------------------------------------------------------------
// The report of one period
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Unusual use
// ---------------------------------------------------------------------------

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  // Not empty (checked above), so the middle values exist.
  const upper = sorted[middle]!;
  return sorted.length % 2 === 1 ? upper : (sorted[middle - 1]! + upper) / 2;
}

export type DailyEnergyTotal = { dayStart: number; kWh: number };

/** Daily totals from rows fetched per day. A day without any row is absent, not zero. */
export function dailyTotals(sources: EnergySources, dayRows: StatisticRowsById, now: number): DailyEnergyTotal[] {
  const byDay = new Map<number, number>();
  for (const [start, kWh] of consumptionPoints(sources, dayRows, now)) {
    const day = startOfLocalDay(start);
    byDay.set(day, (byDay.get(day) ?? 0) + kWh);
  }
  return [...byDay.entries()]
    .map(([dayStart, kWh]) => ({ dayStart, kWh }))
    .sort((left, right) => left.dayStart - right.dayStart);
}

/**
 * A day is unusual when it used at least `ratio` times the median of the same
 * weekday over the previous `weeks` weeks, and at least `minExcessKWh` more
 * (so a plug going from 5 to 12 Wh is not news). At least `minSamples` of
 * those weekdays must have data.
 */
export const HIGH_USAGE_RULE = { ratio: 1.5, minExcessKWh: 0.3, weeks: 8, minSamples: 4 } as const;

export type HighUsageDay = {
  dayStart: number;
  kWh: number;
  baselineKWh: number;
  ratio: number;
  samples: number;
  /** Today so far (already above the usual whole day) rather than yesterday. */
  isToday: boolean;
};

export function detectHighUsageDay(
  days: readonly DailyEnergyTotal[],
  now: number,
  rule: { ratio: number; minExcessKWh: number; weeks: number; minSamples: number } = HIGH_USAGE_RULE,
): HighUsageDay | null {
  const byDay = new Map(days.map((day) => [day.dayStart, day.kWh]));
  const today = startOfLocalDay(now);
  for (const candidate of [today, addLocalDays(today, -1)]) {
    const kWh = byDay.get(candidate);
    if (kWh === undefined) continue;
    const samples: number[] = [];
    for (let week = 1; week <= rule.weeks; week += 1) {
      const value = byDay.get(addLocalDays(candidate, -7 * week));
      if (value !== undefined) samples.push(value);
    }
    const baseline = median(samples);
    if (baseline === null || samples.length < rule.minSamples) continue;
    if (kWh >= rule.ratio * baseline && kWh - baseline >= rule.minExcessKWh) {
      return {
        dayStart: candidate,
        kWh,
        baselineKWh: baseline,
        ratio: baseline > 0 ? kWh / baseline : Number.POSITIVE_INFINITY,
        samples: samples.length,
        isToday: candidate === today,
      };
    }
  }
  return null;
}

export type HourlyPowerPoint = { start: number; watts: number };

export type DevicePowerSeries = {
  deviceId: string;
  name: string;
  entityId: string;
  points: readonly HourlyPowerPoint[];
};

/**
 * A device is on longer than usual when today's "on" hours (hourly mean at or
 * above `onWatts`) reach max(factor x usual, usual + extraHours), where usual
 * is the median of its daily "on" hours over the previous `baselineDays` days,
 * of which at least `minBaselineDays` have data. A device that is usually off
 * is flagged after `extraHours` on.
 */
export const LONG_RUN_RULE = {
  onWatts: 2,
  factor: 2,
  extraHours: 3,
  baselineDays: 28,
  minBaselineDays: 7,
} as const;

export type LongRunningDevice = {
  deviceId: string;
  name: string;
  entityId: string;
  hoursToday: number;
  typicalHours: number;
  baselineDays: number;
};

export function powerPointsFromRows(rows: readonly StatisticRow[] | undefined): HourlyPowerPoint[] {
  return (rows ?? [])
    .filter((row) => row.mean !== null)
    .map((row) => ({ start: row.start, watts: row.mean as number }));
}

export function detectLongRunningDevice(
  series: readonly DevicePowerSeries[],
  now: number,
  rule: {
    onWatts: number;
    factor: number;
    extraHours: number;
    baselineDays: number;
    minBaselineDays: number;
  } = LONG_RUN_RULE,
): LongRunningDevice | null {
  const today = startOfLocalDay(now);
  const baselineStart = addLocalDays(today, -rule.baselineDays);
  let best: LongRunningDevice | null = null;
  for (const device of series) {
    const onHoursByDay = new Map<number, number>();
    for (const point of device.points) {
      if (point.start < baselineStart) continue;
      const day = startOfLocalDay(point.start);
      onHoursByDay.set(day, (onHoursByDay.get(day) ?? 0) + (point.watts >= rule.onWatts ? 1 : 0));
    }
    const hoursToday = onHoursByDay.get(today) ?? 0;
    const baseline = [...onHoursByDay.entries()].filter(([day]) => day < today).map(([, hours]) => hours);
    const typical = median(baseline);
    if (typical === null || baseline.length < rule.minBaselineDays) continue;
    const threshold = Math.max(rule.factor * typical, typical + rule.extraHours);
    if (hoursToday < threshold) continue;
    if (!best || hoursToday - typical > best.hoursToday - best.typicalHours) {
      best = {
        deviceId: device.deviceId,
        name: device.name,
        entityId: device.entityId,
        hoursToday,
        typicalHours: typical,
        baselineDays: baseline.length,
      };
    }
  }
  return best;
}
