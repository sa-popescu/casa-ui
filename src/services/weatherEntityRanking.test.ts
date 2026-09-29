import { describe, expect, it } from 'vitest';
import type { MockEntityStateMap } from '../types/ha';
import { pickWeatherEntityId } from './weatherEntityRanking';

const states: MockEntityStateMap = {
  'weather.openweathermap': {
    state: 'cloudy',
    rawAttributes: { humidity: 60, pressure: 1012, wind_speed: 10, apparent_temperature: 14 },
  },
  'weather.forecast_home': {
    state: 'cloudy',
    rawAttributes: { supported_features: 3, humidity: 60, pressure: 1012 },
  },
  'weather.appleweather': {
    state: 'cloudy',
    rawAttributes: {
      supported_features: 3,
      humidity: 60,
      pressure: 1012,
      wind_speed: 10,
      wind_gust_speed: 20,
      uv_index: 2,
      apparent_temperature: 14,
    },
  },
  'weather.openweathermapforecast': { state: 'unknown', rawAttributes: { supported_features: 2 } },
};

describe('pickWeatherEntityId', () => {
  it('prefers the entity with a forecast and the most readings', () => {
    expect(pickWeatherEntityId(states)).toBe('weather.appleweather');
  });

  it('keeps an entity the owner chose, forecast or not', () => {
    expect(pickWeatherEntityId(states, 'weather.openweathermap')).toBe('weather.openweathermap');
  });

  it('ignores a chosen entity that no longer exists', () => {
    expect(pickWeatherEntityId(states, 'weather.gone')).toBe('weather.appleweather');
  });

  it('skips unavailable entities when an available one exists', () => {
    expect(pickWeatherEntityId({
      'weather.a': { state: 'unavailable', rawAttributes: { supported_features: 3 } },
      'weather.b': { state: 'sunny', rawAttributes: {} },
    })).toBe('weather.b');
  });

  it('returns null without weather entities', () => {
    expect(pickWeatherEntityId({ 'sensor.x': { state: '1' } })).toBeNull();
  });
});
