import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDateForLocale, formatNumberForLocale } from './I18nProvider';

afterEach(() => vi.restoreAllMocks());

describe('cached Intl formatters', () => {
  it('builds one number formatter per locale and options, and formats as Intl does', () => {
    const spy = vi.spyOn(Intl, 'NumberFormat');
    const options = { maximumFractionDigits: 1 };

    expect(formatNumberForLocale('ro', 21.46, options)).toBe(new Intl.NumberFormat('ro', options).format(21.46));
    spy.mockClear();
    formatNumberForLocale('ro', 21.46, { maximumFractionDigits: 1 });
    formatNumberForLocale('ro', 19, { maximumFractionDigits: 1 });
    expect(spy).not.toHaveBeenCalled();

    // Another locale, or other options, is another formatter.
    expect(formatNumberForLocale('en', 21.46, options)).toBe('21.5');
    expect(formatNumberForLocale('ro', 21.46, { maximumFractionDigits: 0 })).toBe('21');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('caches date formatters the same way', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    const moment = Date.UTC(2026, 8, 30, 12, 0);
    const options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' };
    const first = formatDateForLocale('fr', moment, options);
    spy.mockClear();
    expect(formatDateForLocale('fr', moment, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })).toBe(first);
    expect(spy).not.toHaveBeenCalled();
  });
});
