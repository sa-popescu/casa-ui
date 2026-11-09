// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  parseIndexMeasurement,
  parseMonetaryAmount,
  parseSubmittedFlag,
  readAttributeNumber,
  readAttributeText,
  readPayments,
} from './consumptionEbloc';

/**
 * The e-bloc integration's text, read one attribute at a time. Its two ways
 * of saying "nothing" never become a value, and no unit or currency is added.
 */
describe('e-bloc attributes', () => {
  it('reads text, mapping the sentinel and blanks onto null', () => {
    const attributes = { code: '  AF97665 ', unknown: 'Necunoscut', blank: '  ', count: 3, broken: Number.NaN };
    expect(readAttributeText(attributes, 'code')).toBe('AF97665');
    expect(readAttributeText(attributes, 'count')).toBe('3');
    expect(readAttributeText(attributes, 'unknown')).toBeNull();
    expect(readAttributeText(attributes, 'blank')).toBeNull();
    expect(readAttributeText(attributes, 'broken')).toBeNull();
    expect(readAttributeText(attributes, 'missing')).toBeNull();
    expect(readAttributeText(undefined, 'code')).toBeNull();
  });

  it('reads a number only where the text holds one', () => {
    expect(readAttributeNumber({ people: '3' }, 'people')).toBe(3);
    expect(readAttributeNumber({ people: 'Necunoscut' }, 'people')).toBeNull();
    expect(readAttributeNumber({ people: 'three' }, 'people')).toBeNull();
  });

  it('keeps the stated currency and discards an amount without one', () => {
    expect(parseMonetaryAmount('420.41 RON')).toEqual({ value: 420.41, currency: 'RON' });
    expect(parseMonetaryAmount('1 234.50 RON')).toEqual({ value: 1234.5, currency: 'RON' });
    expect(parseMonetaryAmount('-12.00RON')).toEqual({ value: -12, currency: 'RON' });
    expect(parseMonetaryAmount('420.41')).toBeNull();
    expect(parseMonetaryAmount(null)).toBeNull();
  });

  it('keeps the unit and the decimals of a meter index', () => {
    expect(parseIndexMeasurement('1234 mc')).toEqual({ value: 1234, unit: 'mc', precision: 0 });
    expect(parseIndexMeasurement('12.345')).toEqual({ value: 12.345, unit: '', precision: 3 });
    expect(parseIndexMeasurement('index')).toBeNull();
    expect(parseIndexMeasurement(null)).toBeNull();
  });

  it('reads the submitted flag as yes, no or unknown', () => {
    expect(parseSubmittedFlag('Da')).toBe(true);
    expect(parseSubmittedFlag('Nu')).toBe(false);
    expect(parseSubmittedFlag('Poate')).toBeNull();
    expect(parseSubmittedFlag(null)).toBeNull();
  });

  it('reads the receipts up to the first gap', () => {
    const payments = readPayments({
      'Chitanță 1': '1001',
      'Data 1': '2026-07-02',
      'Sumă plătită 1': '420.41 RON',
      'Chitanță 2': '1002',
      'Sumă plătită 2': 'RON',
      // Receipt 3 is missing, so receipt 4 is not part of the run.
      'Chitanță 4': '1004',
    });
    expect(payments).toEqual([
      { receiptNumber: '1001', date: '2026-07-02', amount: { value: 420.41, currency: 'RON' } },
      { receiptNumber: '1002', date: null, amount: null },
    ]);
    expect(readPayments(undefined)).toEqual([]);
  });
});
