/**
 * How the Consumption page writes its readings: measurements in the entity's
 * own unit, amounts in the stated currency, the portal's dates and billing
 * months, and the marker shown wherever a reading is missing. Also the types
 * of the translation and formatting functions the page's pure modules take.
 */
import type { useI18n } from '../../i18n/I18nProvider';
import type { Measurement, MonetaryAmount } from '../../services/consumptionTypes';

export type Translate = ReturnType<typeof useI18n>['t'];
export type NumberFormatter = ReturnType<typeof useI18n>['formatNumber'];
export type DateFormatter = ReturnType<typeof useI18n>['formatDate'];

/** Shown wherever a reading is missing, so an empty slot stays visibly empty. */
export const EMPTY_VALUE = '—';

/**
 * Formats a measurement with the unit and precision the entity itself reports.
 * Neither is assumed: a plug that says mA is shown in mA.
 */
export function formatMeasurement(formatNumber: NumberFormatter, measurement: Measurement | null) {
  if (measurement === null) {
    return EMPTY_VALUE;
  }
  const formatted = formatNumber(measurement.value, {
    minimumFractionDigits: measurement.precision,
    maximumFractionDigits: measurement.precision,
  });
  return measurement.unit ? `${formatted} ${measurement.unit}` : formatted;
}

/** Formats an amount in the currency the portal stated. None is ever inferred. */
export function formatMonetaryAmount(formatNumber: NumberFormatter, amount: MonetaryAmount | null) {
  if (amount === null) {
    return EMPTY_VALUE;
  }
  const formatted = formatNumber(amount.value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${amount.currency}`;
}

/**
 * The portal writes plain `YYYY-MM-DD` dates. One that parses is shown in the
 * viewer's locale; anything else is shown exactly as it arrived rather than
 * being reinterpreted.
 */
export function formatPortalDate(formatDate: DateFormatter, value: string | null) {
  if (value === null) {
    return EMPTY_VALUE;
  }
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return formatDate(parsed, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** `2026-07` is a billing period, not a day, so it is formatted as a month. */
export function formatPortalMonth(formatDate: DateFormatter, value: string | null) {
  if (value === null) {
    return EMPTY_VALUE;
  }
  const parsed = /^\d{4}-\d{2}$/.test(value) ? new Date(`${value}-01T00:00:00`) : null;
  if (parsed === null || Number.isNaN(parsed.getTime())) {
    return value;
  }
  return formatDate(parsed, { year: 'numeric', month: 'long' });
}
