/**
 * Unusual use: the two rules that read the statistics for something worth
 * saying, a day well above the same weekday's usual and a device on for
 * longer than it usually is.
 */
import { addLocalDays, startOfLocalDay } from './energyCalendar';
import { consumptionPoints } from './energyPoints';
import type { EnergySources } from './energySources';
import type { StatisticRow, StatisticRowsById } from './energyStatisticsProtocol';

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
