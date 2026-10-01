import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../types/ha';
import { findWeatherCompanions, pickWeatherEntityId, weatherStandInFor } from './weatherEntityRanking';

const states: HaEntityStateMap = {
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

  it('fills in for a chosen entity that is not answering, and says whose place it takes', () => {
    const withChoiceDown: HaEntityStateMap = {
      ...states,
      'weather.ride_forecast': { state: 'unavailable', rawAttributes: { friendly_name: 'Ride Forecast', supported_features: 3 } },
    };
    const shown = pickWeatherEntityId(withChoiceDown, 'weather.ride_forecast');
    expect(shown).toBe('weather.appleweather');
    expect(weatherStandInFor(withChoiceDown, 'weather.ride_forecast', shown)).toBe('Ride Forecast');
    expect(weatherStandInFor(states, 'weather.openweathermap', 'weather.openweathermap')).toBeNull();
  });

  it('keeps an unavailable choice when nothing else answers', () => {
    const allDown: HaEntityStateMap = {
      'weather.ride_forecast': { state: 'unavailable', rawAttributes: { supported_features: 3 } },
      'weather.other': { state: 'unavailable', rawAttributes: {} },
    };
    expect(pickWeatherEntityId(allDown, 'weather.ride_forecast')).toBe('weather.ride_forecast');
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

  it('prefers the entity that also reports ozone when the rest ties', () => {
    const readings = {
      supported_features: 3,
      humidity: 1, pressure: 1, wind_speed: 1, wind_bearing: 1, wind_gust_speed: 1,
      visibility: 1, uv_index: 1, dew_point: 1, cloud_coverage: 1, apparent_temperature: 1,
    };
    expect(pickWeatherEntityId({
      'weather.appleweather': { state: 'cloudy', rawAttributes: readings },
      'weather.ride_forecast': { state: 'cloudy', rawAttributes: { ...readings, ozone: 55 } },
    })).toBe('weather.ride_forecast');
  });
});

describe('findWeatherCompanions', () => {
  const companionStates: HaEntityStateMap = {
    'weather.ride_forecast': { state: 'cloudy', rawAttributes: { friendly_name: 'Ride Forecast' } },
    'sensor.ride_forecast_scor_moto': { state: '100', rawAttributes: { friendly_name: 'Ride Forecast scor moto' } },
    'sensor.ride_forecast_pm2_5': {
      state: '9.3',
      rawAttributes: { friendly_name: 'Ride Forecast PM2.5', unit_of_measurement: 'µg/m³' },
    },
    'binary_sensor.ride_forecast_risc_inghet': { state: 'off', rawAttributes: { friendly_name: 'Ride Forecast risc de îngheț' } },
    'sensor.ride_forecast_polen': { state: 'unavailable', rawAttributes: { friendly_name: 'Ride Forecast polen' } },
    'sensor.ride_forecastrology': { state: '1', rawAttributes: { friendly_name: 'Other' } },
  };

  it('lists the sensors named after the weather entity, without its name', () => {
    expect(findWeatherCompanions('weather.ride_forecast', companionStates)).toEqual([
      { entityId: 'sensor.ride_forecast_scor_moto', label: 'Scor moto', state: '100', numericValue: 100, isBinary: false },
      { entityId: 'sensor.ride_forecast_pm2_5', label: 'PM2.5', state: '9.3', numericValue: 9.3, unit: 'µg/m³', isBinary: false },
      { entityId: 'binary_sensor.ride_forecast_risc_inghet', label: 'Risc de îngheț', state: 'off', isBinary: true },
    ]);
  });

  it('finds nothing for a weather entity without companions', () => {
    expect(findWeatherCompanions('weather.appleweather', companionStates)).toEqual([]);
    expect(findWeatherCompanions(undefined, companionStates)).toEqual([]);
  });
});
