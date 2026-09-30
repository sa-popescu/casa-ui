import type { useI18n } from '../../i18n/I18nProvider';
import type { EnergyBucketSize } from '../../services/energyInsightsModel';
import { ENERGY_TARIFF_CURRENCY } from '../../services/energyTariff';

type I18n = ReturnType<typeof useI18n>;
type NumberFormatter = I18n['formatNumber'];
type DateFormatter = I18n['formatDate'];

/** Small totals keep more digits, so a plug's 0.012 kWh does not read as zero. */
export function kWhDigits(value: number) {
  const magnitude = Math.abs(value);
  if (magnitude >= 100) return 0;
  if (magnitude >= 10) return 1;
  if (magnitude >= 0.1) return 2;
  return 3;
}

export function formatKWh(formatNumber: NumberFormatter, value: number) {
  const digits = kWhDigits(value);
  return `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} kWh`;
}

export function formatMoney(formatNumber: NumberFormatter, value: number) {
  return formatNumber(value, { style: 'currency', currency: ENERGY_TARIFF_CURRENCY });
}

/** A price per kWh may need four decimals (0.7845 lei). */
export function formatUnitPrice(formatNumber: NumberFormatter, value: number) {
  return formatNumber(value, {
    style: 'currency',
    currency: ENERGY_TARIFF_CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

export function formatWatts(formatNumber: NumberFormatter, watts: number) {
  if (Math.abs(watts) >= 10_000) {
    return `${formatNumber(watts / 1000, { maximumFractionDigits: 1 })} kW`;
  }
  return `${formatNumber(watts, { maximumFractionDigits: watts < 10 ? 1 : 0 })} W`;
}

export function formatChange(formatNumber: NumberFormatter, change: number) {
  return formatNumber(change, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' });
}

export function formatHours(formatNumber: NumberFormatter, hours: number) {
  return formatNumber(hours, { style: 'unit', unit: 'hour', unitDisplay: 'long', maximumFractionDigits: 1 });
}

export function formatClockHour(formatDate: DateFormatter, hour: number) {
  return formatDate(new Date(2024, 0, 1, hour), { hour: '2-digit', minute: '2-digit' });
}

/** The short label under a bar. */
export function formatBucketAxisLabel(formatDate: DateFormatter, start: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') return formatDate(start, { hour: '2-digit' });
  if (bucket === 'day') return formatDate(start, { day: 'numeric' });
  return formatDate(start, { month: 'short' });
}

/** The full name of a bar, for the readout, the table and screen readers. */
export function formatBucketLabel(formatDate: DateFormatter, start: number, end: number, bucket: EnergyBucketSize) {
  if (bucket === 'hour') {
    const from = formatDate(start, { hour: '2-digit', minute: '2-digit' });
    const to = formatDate(end, { hour: '2-digit', minute: '2-digit' });
    return `${from}–${to}`;
  }
  if (bucket === 'day') return formatDate(start, { weekday: 'short', day: 'numeric', month: 'short' });
  return formatDate(start, { month: 'long', year: 'numeric' });
}
