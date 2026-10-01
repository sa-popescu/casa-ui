import { describe, expect, it } from 'vitest';
import {
  draftFromTariff,
  EMPTY_ENERGY_TARIFF_DRAFT,
  ENERGY_TARIFF_APP_ID,
  isNightHour,
  nightHoursPerDay,
  parseDecimalInput,
  parseEnergyTariff,
  priceForHour,
  readSharedEnergyTariff,
  serializeEnergyTariff,
  tariffFromDraft,
  type EnergyTariff,
} from './energyTariff';

const TARIFF: EnergyTariff = {
  currency: 'RON',
  dayPrice: 1.25,
  night: { price: 0.78, startHour: 22, endHour: 6 },
  monthlyFee: 12.5,
};

describe('the stored tariff', () => {
  it('round-trips through the shared app configuration', () => {
    const shared = serializeEnergyTariff(TARIFF, ' admin-1 ', Date.UTC(2026, 8, 30));
    expect(shared).toEqual({ tariff: TARIFF, updatedAt: '2026-09-30T00:00:00.000Z', updatedByUserId: 'admin-1' });
    expect(readSharedEnergyTariff({ [ENERGY_TARIFF_APP_ID]: shared })).toEqual(TARIFF);
    expect(readSharedEnergyTariff({})).toBeNull();
    expect(readSharedEnergyTariff({ [ENERGY_TARIFF_APP_ID]: null })).toBeNull();
  });

  it('refuses anything out of shape', () => {
    const invalid: unknown[] = [
      null,
      {},
      { dayPrice: -1 },
      { dayPrice: 101 },
      { dayPrice: '1.2' },
      { dayPrice: 1, currency: 'EUR' },
      { dayPrice: 1, night: { price: 1, startHour: 22, endHour: 22 } },
      { dayPrice: 1, night: { price: 1, startHour: 24, endHour: 6 } },
      { dayPrice: 1, night: { price: 1, startHour: 1.5, endHour: 6 } },
      { dayPrice: 1, monthlyFee: -5 },
    ];
    for (const value of invalid) expect(parseEnergyTariff(value)).toBeNull();
    expect(parseEnergyTariff({ dayPrice: 0.9 })).toEqual({ currency: 'RON', dayPrice: 0.9, night: null, monthlyFee: null });
  });
});

describe('night hours', () => {
  it('wraps a night window across midnight', () => {
    const night = TARIFF.night!;
    expect([21, 22, 23, 0, 5, 6].map((hour) => isNightHour(night, hour))).toEqual([false, true, true, true, true, false]);
    expect(nightHoursPerDay(night)).toBe(8);
    expect(priceForHour(TARIFF, 23)).toBe(0.78);
    expect(priceForHour(TARIFF, 12)).toBe(1.25);
  });

  it('also takes a window inside one day', () => {
    const night = { price: 0.5, startHour: 1, endHour: 5 };
    expect([0, 1, 4, 5].map((hour) => isNightHour(night, hour))).toEqual([false, true, true, false]);
    expect(nightHoursPerDay(night)).toBe(4);
  });

  it('has one price all day without a night tariff', () => {
    expect(priceForHour({ ...TARIFF, night: null }, 23)).toBe(1.25);
  });
});

describe('the editor draft', () => {
  it('reads either decimal notation and nothing else', () => {
    expect(parseDecimalInput('1,25')).toBe(1.25);
    expect(parseDecimalInput(' 0.7845 ')).toBe(0.7845);
    expect(parseDecimalInput('1.234,5')).toBeNull();
    expect(parseDecimalInput('-1')).toBeNull();
    expect(parseDecimalInput('abc')).toBeNull();
  });

  it('turns a complete draft into a tariff', () => {
    expect(tariffFromDraft(draftFromTariff(TARIFF))).toEqual({ tariff: TARIFF, errors: null });
    const flat = tariffFromDraft({ ...EMPTY_ENERGY_TARIFF_DRAFT, dayPrice: '1,1' });
    expect(flat).toEqual({ tariff: { currency: 'RON', dayPrice: 1.1, night: null, monthlyFee: null }, errors: null });
  });

  it('says what is wrong with each field', () => {
    expect(tariffFromDraft(EMPTY_ENERGY_TARIFF_DRAFT).errors).toEqual({ dayPrice: 'required' });
    const result = tariffFromDraft({
      dayPrice: 'x',
      nightEnabled: true,
      nightPrice: '',
      nightStartHour: '6',
      nightEndHour: '6',
      monthlyFee: 'lots',
    });
    expect(result.errors).toEqual({
      dayPrice: 'invalid',
      nightPrice: 'required',
      nightEndHour: 'same_hours',
      monthlyFee: 'invalid',
    });
    expect(result.tariff).toBeNull();
  });
});
