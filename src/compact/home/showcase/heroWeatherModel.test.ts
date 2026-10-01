import { describe, expect, it } from 'vitest';
import { at } from '../../../test/must';
import type { HaEntityStateMap, WeatherForecastEntry } from '../../../types/ha';
import { weatherIconVariant } from './AnimatedWeatherIcon';
import {
  describeHeroWeather,
  heroSky,
  hourlySlots,
  isNightAt,
  pickWeatherHighlights,
  selectHeroStates,
} from './heroWeatherModel';

// 20:41 in the local time zone, the evening the live snapshot was taken.
const NOW = new Date(2026, 8, 30, 20, 41, 0);
const hour = (offset: number) => new Date(2026, 8, 30, 20 + offset, 0, 0).toISOString();
const day = (offset: number) => new Date(2026, 8, 30 + offset, 0, 0, 0).toISOString();

const SUN = {
  state: 'below_horizon',
  rawAttributes: {
    // Sunrise at 07:11 and sunset at 18:58, local.
    next_rising: new Date(2026, 9, 1, 7, 11).toISOString(),
    next_setting: new Date(2026, 9, 1, 18, 58).toISOString(),
  },
};

const MOTOMETEO: HaEntityStateMap = {
  'sun.sun': SUN,
  'weather.motometeo': {
    state: 'clear-night',
    rawAttributes: {
      friendly_name: 'MotoMeteo',
      temperature: 16.9,
      apparent_temperature: 14.5,
      temperature_unit: '°C',
      humidity: 45,
      wind_speed: 6.2,
      wind_speed_unit: 'km/h',
      wind_bearing: 40,
      uv_index: 0,
      supported_features: 3,
    },
  },
  'binary_sensor.motometeo_risc_de_inghet': { state: 'off', rawAttributes: { friendly_name: 'MotoMeteo risc de îngheț', device_class: 'cold' } },
  'sensor.motometeo_scor_moto': { state: '100', rawAttributes: { friendly_name: 'MotoMeteo scor moto', eticheta: 'IDEAL' } },
  'sensor.motometeo_temperatura_resimtita': { state: '14.5', rawAttributes: { friendly_name: 'MotoMeteo temperatură resimțită', unit_of_measurement: '°C', device_class: 'temperature' } },
  'sensor.motometeo_indice_uv': { state: '0.0', rawAttributes: { friendly_name: 'MotoMeteo indice UV' } },
  'sensor.motometeo_calitatea_aerului': { state: '23', rawAttributes: { friendly_name: 'MotoMeteo calitatea aerului', device_class: 'aqi' } },
  'sensor.motometeo_polen': { state: '5.6', rawAttributes: { friendly_name: 'MotoMeteo polen' } },
  'sensor.motometeo_temperatura_asfalt': { state: '15.4', rawAttributes: { friendly_name: 'MotoMeteo temperatură asfalt', unit_of_measurement: '°C' } },
  'sensor.motometeo_alerte': { state: '0', rawAttributes: { friendly_name: 'MotoMeteo alerte' } },
  'sensor.kitchen_temperature': { state: '22' },
};

const HOURLY: WeatherForecastEntry[] = [
  { datetime: hour(-2), condition: 'sunny', temperature: 20, precipitationProbability: 90 },
  { datetime: hour(0), condition: 'clear-night', temperature: 17, precipitationProbability: 0 },
  { datetime: hour(1), condition: 'partlycloudy', temperature: 16, precipitationProbability: 20 },
  { datetime: hour(2), condition: 'rainy', temperature: 15, precipitationProbability: 55 },
  ...Array.from({ length: 30 }, (_, index) => ({ datetime: hour(3 + index), condition: 'sunny', temperature: 12, precipitationProbability: 5 })),
];
const DAILY: WeatherForecastEntry[] = [
  { datetime: day(0), condition: 'cloudy', temperature: 21.7, templow: 12.1, precipitationProbability: 30 },
  { datetime: day(1), condition: 'sunny', temperature: 20, templow: 11 },
];

describe('describeHeroWeather', () => {
  it('reads now, the feel, today’s range and the readings', () => {
    const weather = describeHeroWeather({ entity: MOTOMETEO['weather.motometeo'], states: MOTOMETEO, daily: DAILY, hourly: HOURLY, now: NOW });
    expect(weather).toMatchObject({
      condition: 'clear-night',
      night: true,
      temperature: 16.9,
      apparent: 14.5,
      high: 21.7,
      low: 12.1,
      humidity: 45,
      wind: { speed: 6.2, unit: 'km/h', bearing: 40 },
      uv: 0,
    });
    expect(weather.sunrise?.getHours()).toBe(7);
    expect(weather.sunset?.getHours()).toBe(18);
  });

  it('takes the chance of rain from the next twelve hours, else from today', () => {
    const fromHours = describeHeroWeather({ entity: MOTOMETEO['weather.motometeo'], states: MOTOMETEO, daily: DAILY, hourly: HOURLY, now: NOW });
    // The hour already over (90%) does not count.
    expect(fromHours.rainChance).toEqual({ value: 55, window: 'hours' });
    const fromToday = describeHeroWeather({ entity: MOTOMETEO['weather.motometeo'], states: MOTOMETEO, daily: DAILY, hourly: null, now: NOW });
    expect(fromToday.rainChance).toEqual({ value: 30, window: 'today' });
    const none = describeHeroWeather({ entity: MOTOMETEO['weather.motometeo'], states: MOTOMETEO, now: NOW });
    expect(none.rainChance).toBeUndefined();
    expect(none.high).toBeUndefined();
  });

  it('shows temperatures in the unit the weather card is set to', () => {
    const weather = describeHeroWeather({ entity: MOTOMETEO['weather.motometeo'], states: MOTOMETEO, daily: DAILY, unit: 'F', now: NOW });
    expect(weather.temperature).toBeCloseTo(62.42, 1);
    expect(weather.high).toBeCloseTo(71.06, 1);
  });
});

describe('hourlySlots', () => {
  it('starts at the hour under way and keeps 24', () => {
    const slots = hourlySlots({ hourly: HOURLY, states: MOTOMETEO, now: NOW, entity: MOTOMETEO['weather.motometeo'] });
    expect(slots).toHaveLength(24);
    expect(slots[0]).toMatchObject({ isNow: true, condition: 'clear-night', temperature: 17, rainChance: 0 });
    expect(at(slots, 1).isNow).toBe(false);
    expect(slots[2]).toMatchObject({ condition: 'rainy', rainChance: 55 });
  });

  it('draws the hours between sunset and sunrise as night', () => {
    const slots = hourlySlots({ hourly: HOURLY, states: MOTOMETEO, now: NOW });
    const byHour = new Map(slots.map((slot) => [slot.time?.getHours(), slot.night]));
    expect(byHour.get(21)).toBe(true);
    expect(byHour.get(3)).toBe(true);
    expect(byHour.get(7)).toBe(true);
    expect(byHour.get(8)).toBe(false);
    expect(byHour.get(18)).toBe(false);
    expect(byHour.get(19)).toBe(true);
  });

  it('believes the service’s own day and night first', () => {
    const slots = hourlySlots({ hourly: [{ datetime: hour(1), condition: 'sunny', isDaytime: true }], states: MOTOMETEO, now: NOW });
    expect(at(slots, 0).night).toBe(false);
  });

  it('knows night without the sun only from the condition', () => {
    expect(isNightAt(NOW, {})).toBeUndefined();
    const slots = hourlySlots({ hourly: HOURLY.slice(1, 3), states: {}, now: NOW });
    expect(slots.map((slot) => slot.night)).toEqual([true, false]);
  });

  it('converts to the card’s unit', () => {
    const slots = hourlySlots({ hourly: HOURLY.slice(1, 2), states: {}, unit: 'F', entity: MOTOMETEO['weather.motometeo'], now: NOW });
    expect(at(slots, 0).temperature).toBeCloseTo(62.6, 1);
  });
});

describe('pickWeatherHighlights', () => {
  it('keeps MotoMeteo’s frost risk, riding score, air, pollen and road, in that order', () => {
    const highlights = pickWeatherHighlights('weather.motometeo', MOTOMETEO);
    expect(highlights.map((highlight) => highlight.kind)).toEqual(['frost', 'riding', 'air', 'pollen', 'road']);
    expect(highlights.map((highlight) => highlight.label)).toEqual([
      'Risc de îngheț',
      'Scor moto',
      'Calitatea aerului',
      'Polen',
      'Temperatură asfalt',
    ]);
    expect(at(highlights, 0).warning).toBe(false);
    expect(highlights[1]).toMatchObject({ note: 'IDEAL', warning: false });
    expect(at(highlights, 4).reading).toMatchObject({ numericValue: 15.4, unit: '°C' });
  });

  it('puts a frost risk and weather alerts first as warnings', () => {
    const states: HaEntityStateMap = {
      ...MOTOMETEO,
      'binary_sensor.motometeo_risc_de_inghet': { ...MOTOMETEO['binary_sensor.motometeo_risc_de_inghet'], state: 'on' },
      'sensor.motometeo_alerte': { ...MOTOMETEO['sensor.motometeo_alerte'], state: '2' },
    };
    const highlights = pickWeatherHighlights('weather.motometeo', states);
    expect(highlights.slice(0, 2).map((highlight) => [highlight.kind, highlight.warning])).toEqual([
      ['frost', true],
      ['alerts', true],
    ]);
  });

  it('shows nothing for a weather service without companions, or unavailable ones', () => {
    expect(pickWeatherHighlights('weather.home', { 'weather.home': { state: 'sunny' } })).toEqual([]);
    expect(pickWeatherHighlights(null, MOTOMETEO)).toEqual([]);
    const offline: HaEntityStateMap = { ...MOTOMETEO, 'sensor.motometeo_polen': { state: 'unavailable' } };
    expect(pickWeatherHighlights('weather.motometeo', offline).map((highlight) => highlight.kind)).not.toContain('pollen');
  });
});

describe('selectHeroStates', () => {
  it('takes the weather, the sun and the companions, and comes back the same while they are', () => {
    const first = selectHeroStates(MOTOMETEO, 'weather.motometeo');
    expect(Object.keys(first)).toContain('sensor.motometeo_polen');
    expect(Object.keys(first)).not.toContain('sensor.kitchen_temperature');
    const unrelated = { ...MOTOMETEO, 'sensor.kitchen_temperature': { state: '23' } };
    expect(selectHeroStates(unrelated, 'weather.motometeo', first)).toBe(first);
    const colder = { ...MOTOMETEO, 'sensor.motometeo_temperatura_asfalt': { state: '9' } };
    expect(selectHeroStates(colder, 'weather.motometeo', first)).not.toBe(first);
  });
});

describe('the hero’s colours and icon', () => {
  it('follows the sky and the hour', () => {
    expect(heroSky('sunny', false)).toBe('clear-day');
    expect(heroSky('partlycloudy', true)).toBe('clear-night');
    expect(heroSky('pouring', false)).toBe('rain');
    expect(heroSky('lightning-rainy', true)).toBe('storm');
    expect(heroSky(undefined, false)).toBe('none');
    expect(weatherIconVariant('partlycloudy', true)).toBe('cloud-moon');
    expect(weatherIconVariant('sunny', false)).toBe('sun');
    expect(weatherIconVariant('hail')).toBe('snow');
    expect(weatherIconVariant('something-new')).toBe('cloud');
  });
});
