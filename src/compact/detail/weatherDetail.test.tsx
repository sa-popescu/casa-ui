// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { at as itemAt } from '../../test/must';
import type { HaEntityStateMap, WeatherForecastEntry } from '../../types/ha';
import { CompactWeatherSheet } from './WeatherDetail';
import {
  compassKey,
  describeWeatherNow,
  forecastKinds,
  forecastLabel,
  initialForecastKind,
  uvLevelKey,
  weatherReadings,
} from './weatherModel';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

// Local noon, so "today" is the same day in any time zone the tests run in.
const NOW = new Date(2026, 8, 29, 12, 0, 0);
const at = (days: number, hours = 12) => new Date(2026, 8, 29 + days, hours, 0, 0).toISOString();

const daily: WeatherForecastEntry[] = [
  { datetime: at(0), condition: 'cloudy', temperature: 24, templow: 15, precipitationProbability: 5 },
  { datetime: at(1), condition: 'rainy', temperature: 19, templow: 12, precipitationProbability: 80, precipitation: 6.5, windSpeed: 22, windBearing: 200 },
  { datetime: at(2), condition: 'sunny', temperature: 21, templow: 11 },
];
const hourly: WeatherForecastEntry[] = [
  { datetime: at(0, 10), condition: 'cloudy', temperature: 20 },
  { datetime: at(0, 12), condition: 'cloudy', temperature: 22 },
  { datetime: at(0, 13), condition: 'partlycloudy', temperature: 23, precipitationProbability: 20 },
];

const states: HaEntityStateMap = {
  'weather.apple': {
    state: 'cloudy',
    rawAttributes: {
      friendly_name: 'AppleWeather',
      supported_features: 3,
      temperature: 22.1,
      apparent_temperature: 19.4,
      humidity: 39,
      pressure: 1021.28,
      pressure_unit: 'hPa',
      wind_speed: 20,
      wind_speed_unit: 'km/h',
      wind_bearing: 44,
      uv_index: 2,
      attribution: 'Data provided by Apple Weather',
    },
  },
  'sensor.apple_pollen': { state: '3', rawAttributes: { friendly_name: 'AppleWeather Pollen', unit_of_measurement: 'grains' } },
  'binary_sensor.apple_rain_soon': { state: 'on', rawAttributes: { friendly_name: 'AppleWeather Rain soon' } },
};

describe('weather model', () => {
  it('offers only the forecast kinds the entity serves', () => {
    expect(forecastKinds({ state: 'sunny', rawAttributes: { supported_features: 3 } })).toEqual(['hourly', 'daily']);
    expect(forecastKinds({ state: 'sunny', rawAttributes: { supported_features: 2 } })).toEqual(['hourly']);
    expect(forecastKinds({ state: 'sunny' })).toEqual([]);
    expect(initialForecastKind(['hourly', 'daily'], 'hourly')).toBe('hourly');
    expect(initialForecastKind(['hourly', 'daily'], 'twice_daily')).toBe('daily');
    expect(initialForecastKind(['hourly'], null)).toBe('hourly');
    expect(initialForecastKind([], 'daily')).toBeNull();
  });

  it('reads the day’s range from today’s forecast and makes nothing up', () => {
    expect(describeWeatherNow(states['weather.apple'], daily, NOW)).toEqual({
      condition: 'cloudy',
      temperature: 22.1,
      apparent: 19.4,
      high: 24,
      low: 15,
    });
    expect(describeWeatherNow({ state: 'sunny', rawAttributes: {} }, null, NOW)).toEqual({ condition: 'sunny' });
  });

  it('lists only the readings the entity reports, with their units', () => {
    expect(weatherReadings(states['weather.apple']).map((reading) => [reading.id, reading.unit])).toEqual([
      ['humidity', '%'],
      ['wind', 'km/h'],
      ['pressure', 'hPa'],
      ['uv', undefined],
    ]);
    expect(weatherReadings(states['weather.apple']).find((reading) => reading.id === 'wind')?.bearing).toBe(44);
  });

  it('turns bearings and UV into words', () => {
    expect(compassKey(44)).toBe('detail.weather.dir.ne');
    expect(compassKey(200)).toBe('detail.weather.dir.s');
    expect(compassKey(350)).toBe('detail.weather.dir.n');
    expect(compassKey('NNE')).toBeNull();
    expect(uvLevelKey(2)).toBe('detail.weather.uv.low');
    expect(uvLevelKey(7)).toBe('detail.weather.uv.high');
    expect(uvLevelKey(11)).toBe('detail.weather.uv.extreme');
  });

  it('labels hours, days and halves of days', () => {
    const t = (key: TranslationKey, params?: Record<string, string | number>) => (params ? `${key}:${params.day}` : key);
    const formatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-GB', options).format(value);
    expect(forecastLabel(itemAt(daily, 0), 0, 'daily', t, formatDate, NOW)).toBe('detail.weather.today');
    expect(forecastLabel(itemAt(daily, 1), 1, 'daily', t, formatDate, NOW)).toBe('Wed');
    expect(forecastLabel(itemAt(hourly, 2), 2, 'hourly', t, formatDate, NOW)).toBe('13:00');
    expect(forecastLabel({ ...itemAt(daily, 1), isDaytime: false }, 1, 'twice_daily', t, formatDate, NOW)).toBe('detail.weather.nightPart:Wed');
  });
});

describe('CompactWeatherSheet', () => {
  function open(forecasts: Parameters<typeof CompactWeatherSheet>[0]['forecasts'], preferredKind: string | null = 'daily') {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    renderLocalized(
      <CompactWeatherSheet
        open
        onClose={vi.fn()}
        entityId="weather.apple"
        states={states}
        forecasts={forecasts}
        preferredKind={preferredKind}
        connected
      />,
    );
    return screen.getByRole('dialog', { name: 'AppleWeather' });
  }

  it('shows now, the forecast with a switch between kinds, and every reading', () => {
    const sheet = open({ daily, hourly, twice_daily: null });
    expect(sheet.textContent).toContain('22°');
    expect(sheet.textContent).toContain('Feels like 19°');
    expect(sheet.textContent).toContain('High 24° · Low 15°');

    const kinds = within(sheet).getByRole('radiogroup', { name: 'Forecast type' });
    expect(within(kinds).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['Hourly', 'Daily']);
    expect(within(kinds).getByRole('radio', { name: 'Daily' }).getAttribute('aria-checked')).toBe('true');

    const slots = within(within(sheet).getByRole('group', { name: 'Forecast' })).getAllByRole('button');
    expect(slots).toHaveLength(3);
    expect(itemAt(slots, 0).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(itemAt(slots, 1));
    expect(itemAt(slots, 1).getAttribute('aria-pressed')).toBe('true');
    const details = within(sheet).getByRole('heading', { name: /^Details for / }).closest('section') as HTMLElement;
    expect(details.textContent).toContain('80%');
    expect(details.textContent).toContain('6.5 mm');
    expect(details.textContent).toContain('22 km/h · S');

    fireEvent.click(within(kinds).getByRole('radio', { name: 'Hourly' }));
    // The hour already gone is left out.
    const hours = within(within(sheet).getByRole('group', { name: 'Forecast' })).getAllByRole('button');
    expect(hours).toHaveLength(2);

    const now = within(sheet).getByRole('heading', { name: 'Right now' }).closest('section') as HTMLElement;
    expect(now.textContent).toContain('39%');
    expect(now.textContent).toContain('1,021 hPa');
    expect(now.textContent).toContain('20 km/h · NE');
    expect(now.textContent).toContain('2 · low');

    const more = within(sheet).getByRole('heading', { name: 'More readings' }).closest('section') as HTMLElement;
    expect(more.textContent).toContain('Pollen');
    expect(more.textContent).toContain('3 grains');
    expect(more.textContent).toContain('Rain soon');
    expect(more.textContent).toContain('Yes');
    expect(sheet.textContent).toContain('Data provided by Apple Weather');
  });

  it('opens on the kind the layout asked for', () => {
    const sheet = open({ daily, hourly }, 'hourly');
    expect(within(sheet).getByRole('radio', { name: 'Hourly' }).getAttribute('aria-checked')).toBe('true');
  });

  it('says the forecast has not arrived rather than showing an empty row', () => {
    const sheet = open({ daily: null, hourly: null });
    expect(sheet.textContent).toContain('The forecast has not arrived yet.');
  });

  it('explains a missing weather service', () => {
    renderLocalized(<CompactWeatherSheet open onClose={vi.fn()} entityId={undefined} states={{}} connected />);
    expect(screen.getByRole('dialog', { name: 'Weather' }).textContent).toContain('Home Assistant has no weather service.');
  });
});
