import { describe, expect, it } from 'vitest';
import { agreeWithSensor, moonIllumination, moonOver, moonPhaseAt, roundedPhase } from './moonPhase';

// How far apart two phases are on the month's circle.
function apart(a: number, b: number) {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
}
// Two hours of a 29.53-day month.
const TWO_HOURS = 2 / (29.53 * 24);

describe('moonPhaseAt', () => {
  // The phases of January 2024, from the published tables (UTC).
  it.each([
    ['new moon', '2024-01-11T11:57:00Z', 0],
    ['first quarter', '2024-01-18T03:52:00Z', 0.25],
    ['full moon', '2024-01-25T17:54:00Z', 0.5],
    ['last quarter', '2024-02-02T23:18:00Z', 0.75],
    ['full moon', '2026-12-24T01:28:00Z', 0.5],
  ])('finds the %s of %s within a couple of hours', (_name, when, phase) => {
    expect(apart(moonPhaseAt(Date.parse(when)), phase)).toBeLessThan(TWO_HOURS);
  });
});

describe('moonIllumination', () => {
  it('lights nothing at new moon, half at the quarters and all when full', () => {
    expect(moonIllumination(0)).toBeCloseTo(0);
    expect(moonIllumination(0.25)).toBeCloseTo(0.5);
    expect(moonIllumination(0.5)).toBeCloseTo(1);
    expect(moonIllumination(0.75)).toBeCloseTo(0.5);
  });
});

describe('agreeWithSensor', () => {
  it('keeps a phase that lies within the one the sensor names', () => {
    expect(agreeWithSensor(0.3, 'waxing_gibbous')).toBe(0.3);
    expect(agreeWithSensor(0.99, 'new_moon')).toBe(0.99);
  });

  it('moves a phase the sensor disagrees with to the sensor’s nearest edge', () => {
    expect(agreeWithSensor(0.255, 'waxing_gibbous')).toBeCloseTo(7.5 / 28 + 0.001);
    expect(agreeWithSensor(0.52, 'full_moon')).toBeCloseTo(14.5 / 28 - 0.001);
  });

  it('leaves the phase alone without a sensor, or with a state it does not know', () => {
    expect(agreeWithSensor(0.4, undefined)).toBe(0.4);
    expect(agreeWithSensor(0.4, 'unavailable')).toBe(0.4);
  });
});

describe('moonOver', () => {
  const fullMoon = Date.parse('2024-01-25T17:54:00Z');

  it('is seen from the north unless the home lies south of the equator', () => {
    expect(moonOver({}, fullMoon).south).toBe(false);
    expect(moonOver({ 'zone.home': { state: '0', rawAttributes: { latitude: 44.43 } } }, fullMoon).south).toBe(false);
    expect(moonOver({ 'zone.home': { state: '0', rawAttributes: { latitude: -33.9 } } }, fullMoon).south).toBe(true);
  });

  it('reads the moon sensor under its name now or as it was', () => {
    expect(moonOver({ 'sensor.moon_phase': { state: 'full_moon' } }, fullMoon).phase).toBeCloseTo(0.5, 1);
    expect(apart(moonOver({ 'sensor.moon': { state: 'waning_gibbous' } }, fullMoon).phase, 14.5 / 28)).toBeLessThan(0.002);
  });
});

describe('roundedPhase', () => {
  it('rounds to a 96th of the month and wraps the end of the month to new moon', () => {
    expect(roundedPhase(0.503)).toBeCloseTo(48 / 96);
    expect(roundedPhase(0.999)).toBe(0);
  });
});
