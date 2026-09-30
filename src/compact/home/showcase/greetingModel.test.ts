import { describe, expect, it } from 'vitest';
import { firstName, greetingKey, greetingPeriod } from './greetingModel';

const at = (hour: number, minute = 0) => new Date(2026, 8, 30, hour, minute, 0);

describe('greetingPeriod', () => {
  it.each([
    [0, 0, 'night'],
    [4, 59, 'night'],
    [5, 0, 'morning'],
    [11, 59, 'morning'],
    [12, 0, 'afternoon'],
    [17, 59, 'afternoon'],
    [18, 0, 'evening'],
    [21, 59, 'evening'],
    [22, 0, 'night'],
    [23, 30, 'night'],
  ] as const)('%i:%i is %s', (hour, minute, period) => {
    expect(greetingPeriod(at(hour, minute))).toBe(period);
  });

  it('names the catalog key of each period', () => {
    expect(greetingKey(at(8))).toBe('homeHero.greeting.morning');
    expect(greetingKey(at(14))).toBe('homeHero.greeting.afternoon');
    expect(greetingKey(at(20))).toBe('homeHero.greeting.evening');
    expect(greetingKey(at(23))).toBe('homeHero.greeting.night');
  });
});

describe('firstName', () => {
  it('keeps the first word of a full name', () => {
    expect(firstName('Andrei Popescu')).toBe('Andrei');
    expect(firstName('  Ana-Maria  Ionescu ')).toBe('Ana-Maria');
  });

  it('reads an e-mail address or a user name as a name', () => {
    expect(firstName('andrei.popescu@example.com')).toBe('Andrei');
    expect(firstName('andreea_p')).toBe('Andreea');
    expect(firstName('ștefan')).toBe('Ștefan');
  });

  it('has no name for nothing or for a name without letters', () => {
    expect(firstName('')).toBe('');
    expect(firstName(undefined)).toBe('');
    expect(firstName('1234')).toBe('');
  });
});
