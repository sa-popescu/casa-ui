// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { formatDateForLocale, formatNumberForLocale } from '../../i18n/I18nProvider';
import {
  EMPTY_VALUE,
  formatMeasurement,
  formatMonetaryAmount,
  formatPortalDate,
  formatPortalMonth,
  type DateFormatter,
  type NumberFormatter,
} from './consumptionFormat';

const formatNumber: NumberFormatter = (value, options) => formatNumberForLocale('en', value, options);
const formatDate: DateFormatter = (value, options) => formatDateForLocale('en', value, options);

describe('consumption readings as text', () => {
  it('writes a measurement in the unit and precision the entity reports', () => {
    expect(formatMeasurement(formatNumber, { value: 1840, unit: 'W', precision: 0 })).toBe('1,840 W');
    expect(formatMeasurement(formatNumber, { value: 0.5, unit: 'kWh', precision: 2 })).toBe('0.50 kWh');
    // A bare number does not acquire a unit.
    expect(formatMeasurement(formatNumber, { value: 1234, unit: '', precision: 0 })).toBe('1,234');
    expect(formatMeasurement(formatNumber, null)).toBe(EMPTY_VALUE);
  });

  it('writes an amount in the currency the portal stated', () => {
    expect(formatMonetaryAmount(formatNumber, { value: 420.41, currency: 'RON' })).toBe('420.41 RON');
    expect(formatMonetaryAmount(formatNumber, { value: 0, currency: 'RON' })).toBe('0.00 RON');
    expect(formatMonetaryAmount(formatNumber, null)).toBe(EMPTY_VALUE);
  });

  it('writes a portal date in the viewer locale, or exactly as it came', () => {
    expect(formatPortalDate(formatDate, '2026-07-15')).toBe(
      formatDateForLocale('en', new Date(2026, 6, 15), { year: 'numeric', month: 'short', day: 'numeric' }),
    );
    expect(formatPortalDate(formatDate, 'end of the month')).toBe('end of the month');
    expect(formatPortalDate(formatDate, null)).toBe(EMPTY_VALUE);
  });

  it('writes a billing period as a month, and nothing else as one', () => {
    expect(formatPortalMonth(formatDate, '2026-07')).toBe(
      formatDateForLocale('en', new Date(2026, 6, 1), { year: 'numeric', month: 'long' }),
    );
    expect(formatPortalMonth(formatDate, '2026-07-15')).toBe('2026-07-15');
    expect(formatPortalMonth(formatDate, '07/2026')).toBe('07/2026');
    expect(formatPortalMonth(formatDate, null)).toBe(EMPTY_VALUE);
  });
});
