import { describe, expect, it } from 'vitest';
import { sceneFor, sceneInk, sceneKey, toKmh } from './sceneModel';

describe('sceneFor', () => {
  it('gathers Home Assistant’s conditions into seven scenes', () => {
    const kinds = Object.fromEntries(
      ['sunny', 'clear-night', 'partlycloudy', 'cloudy', 'windy', 'windy-variant', 'fog', 'rainy', 'pouring', 'lightning',
        'lightning-rainy', 'hail', 'snowy', 'snowy-rainy', 'exceptional'].map((condition) => [condition, sceneFor(condition, false)?.kind]),
    );
    expect(kinds).toEqual({
      sunny: 'clear',
      'clear-night': 'clear',
      partlycloudy: 'partly',
      cloudy: 'cloudy',
      windy: 'partly',
      'windy-variant': 'cloudy',
      fog: 'fog',
      rainy: 'rain',
      pouring: 'rain',
      lightning: 'storm',
      'lightning-rainy': 'storm',
      hail: 'storm',
      snowy: 'snow',
      'snowy-rainy': 'snow',
      exceptional: 'storm',
    });
  });

  it('draws nothing for a condition it does not know, or none', () => {
    expect(sceneFor('volcanic-ash', false)).toBeNull();
    expect(sceneFor(undefined, true)).toBeNull();
  });

  it('is night when the sun is down, and always for a clear night', () => {
    expect(sceneFor('rainy', true)?.night).toBe(true);
    expect(sceneFor('rainy', false)?.night).toBe(false);
    expect(sceneFor('clear-night', false)?.night).toBe(true);
  });

  it('rains harder or softer with the precipitation of the hour', () => {
    expect(sceneFor('rainy', false)?.intensity).toBe('normal');
    expect(sceneFor('rainy', false, { precipitation: 0.2 })?.intensity).toBe('light');
    expect(sceneFor('rainy', false, { precipitation: 6 })?.intensity).toBe('heavy');
    expect(sceneFor('pouring', false)?.intensity).toBe('heavy');
    // Pouring stays heavy even when the hour's figure is small.
    expect(sceneFor('pouring', false, { precipitation: 0.1 })?.intensity).toBe('heavy');
    // Only rain and storms: snow keeps its own measure.
    expect(sceneFor('snowy', false, { precipitation: 9 })?.intensity).toBe('normal');
  });

  it('blows when the condition says so or the wind is strong, in any unit', () => {
    expect(sceneFor('windy', false)?.windy).toBe(true);
    expect(sceneFor('cloudy', false, { windSpeed: 20, windUnit: 'km/h' })?.windy).toBe(false);
    expect(sceneFor('cloudy', false, { windSpeed: 40, windUnit: 'km/h' })?.windy).toBe(true);
    expect(sceneFor('cloudy', false, { windSpeed: 11, windUnit: 'm/s' })?.windy).toBe(true);
    expect(sceneFor('cloudy', false, { windSpeed: 15, windUnit: 'mph' })?.windy).toBe(false);
  });
});

describe('toKmh', () => {
  it('converts the units Home Assistant uses', () => {
    expect(toKmh(10, 'm/s')).toBeCloseTo(36);
    expect(toKmh(10, 'mph')).toBeCloseTo(16.09, 1);
    expect(toKmh(10, 'kn')).toBeCloseTo(18.52, 1);
    expect(toKmh(10, undefined)).toBe(10);
  });
});

describe('sceneInk', () => {
  it('is dark only on the bright day skies', () => {
    expect(sceneInk({ kind: 'snow', night: false })).toBe('dark');
    expect(sceneInk({ kind: 'fog', night: false })).toBe('dark');
    expect(sceneInk({ kind: 'snow', night: true })).toBe('light');
    expect(sceneInk({ kind: 'clear', night: false })).toBe('light');
    expect(sceneInk({ kind: 'storm', night: false })).toBe('light');
  });
});

describe('sceneKey', () => {
  it('tells apart every way a scene draws differently', () => {
    const keys = new Set([
      sceneFor('rainy', false),
      sceneFor('rainy', true),
      sceneFor('pouring', false),
      sceneFor('rainy', false, { windSpeed: 50 }),
      sceneFor('snowy', false),
    ].map((spec) => (spec ? sceneKey(spec) : '')));
    expect(keys.size).toBe(5);
  });
});

describe('the moon in a scene', () => {
  const moon = { phase: 0.2513, south: false };

  it('carries tonight’s moon on a night, rounded to the steps it is drawn again at', () => {
    expect(sceneFor('clear-night', true, { moon })?.moon).toEqual({ phase: 0.25, south: false });
  });

  it('leaves it out by day', () => {
    expect(sceneFor('sunny', false, { moon })?.moon).toBeUndefined();
  });

  it('starts the scene again when the moon has changed', () => {
    const tonight = sceneFor('clear-night', true, { moon })!;
    const later = sceneFor('clear-night', true, { moon: { phase: 0.3, south: false } })!;
    expect(sceneKey(tonight)).not.toBe(sceneKey(later));
    expect(sceneKey(tonight)).toBe(sceneKey(sceneFor('clear-night', true, { moon: { phase: 0.2515, south: false } })!));
  });
});
