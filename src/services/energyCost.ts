/**
 * What the energy cost: from the Energy dashboard's own cost statistics, or
 * from the tariff set on the Consumption page, split by day and night where
 * the hours are known and blended where only a month's total is.
 */
import { billablePoints, changePoints, combine, type EnergyPoints } from './energyPoints';
import type { EnergySources } from './energySources';
import type { StatisticRowsById } from './energyStatisticsProtocol';
import { isNightHour, nightHoursPerDay, priceForHour, type EnergyTariff } from './energyTariff';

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

export function costPoints(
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
