import { describe, expect, it } from 'vitest';
import { clamp, isRecord, toFiniteNumber, toTrimmedString } from './values';

describe('clamp', () => {
  it('keeps a value inside the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(42, 0, 10)).toBe(10);
  });

  it('returns min when the range is inverted', () => {
    expect(clamp(5, 10, 0)).toBe(10);
  });

  it('lets NaN through', () => {
    expect(clamp(Number.NaN, 0, 10)).toBeNaN();
  });
});

describe('toFiniteNumber', () => {
  it('passes finite numbers through', () => {
    expect(toFiniteNumber(21.5)).toBe(21.5);
    expect(toFiniteNumber(0)).toBe(0);
    expect(toFiniteNumber(-4)).toBe(-4);
  });

  it('rejects non-finite numbers', () => {
    expect(toFiniteNumber(Number.NaN)).toBeUndefined();
    expect(toFiniteNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it('reads numeric strings, with a decimal comma too', () => {
    expect(toFiniteNumber(' 21.5 ')).toBe(21.5);
    expect(toFiniteNumber('21,5')).toBe(21.5);
    expect(toFiniteNumber('21.5 °C')).toBe(21.5);
  });

  it('rejects empty and non-numeric strings and other types', () => {
    expect(toFiniteNumber('')).toBeUndefined();
    expect(toFiniteNumber('   ')).toBeUndefined();
    expect(toFiniteNumber('unavailable')).toBeUndefined();
    expect(toFiniteNumber(null)).toBeUndefined();
    expect(toFiniteNumber(undefined)).toBeUndefined();
    expect(toFiniteNumber(true)).toBeUndefined();
    expect(toFiniteNumber({})).toBeUndefined();
  });
});

describe('isRecord', () => {
  it('accepts plain objects', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
  });

  it('rejects null, arrays and primitives', () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('text')).toBe(false);
    expect(isRecord(3)).toBe(false);
    expect(isRecord(false)).toBe(false);
  });
});

describe('toTrimmedString', () => {
  it('trims strings', () => {
    expect(toTrimmedString('  light.kitchen ')).toBe('light.kitchen');
  });

  it('turns blank strings and non-strings into undefined', () => {
    expect(toTrimmedString('')).toBeUndefined();
    expect(toTrimmedString('   ')).toBeUndefined();
    expect(toTrimmedString(3)).toBeUndefined();
    expect(toTrimmedString(true)).toBeUndefined();
    expect(toTrimmedString(null)).toBeUndefined();
    expect(toTrimmedString(undefined)).toBeUndefined();
  });
});
