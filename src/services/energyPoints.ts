/**
 * Points: kWh (or money) keyed by the start of each statistics row. These
 * turn Home Assistant's rows into what the house used, what a tariff applies
 * to and what the solar panels made.
 */
import { HOUR_MS, startOfLocalHour } from './energyCalendar';
import type { EnergyDeviceSource, EnergySeriesKind, EnergySources } from './energySources';
import type { StatisticRow, StatisticRowsById } from './energyStatisticsProtocol';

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
export function changePoints(rows: readonly StatisticRow[] | undefined) {
  const points: EnergyPoints = new Map();
  for (const row of rows ?? []) {
    if (row.change === null) continue;
    points.set(row.start, (points.get(row.start) ?? 0) + row.change);
  }
  return points;
}

export function combine(parts: Array<{ points: EnergyPoints; sign: 1 | -1 }>, clampAtZero: boolean) {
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

export function solarPoints(sources: EnergySources, rows: StatisticRowsById, now: number) {
  if (!sources.grid || sources.grid.solar.length === 0) return null;
  return combine(
    energyPointsOf(sources.grid.solar, rows, now).map((points) => ({ points, sign: 1 as const })),
    false,
  );
}
