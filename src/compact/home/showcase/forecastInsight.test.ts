import { describe, expect, it } from 'vitest';
import type { WeatherForecastEntry } from '../../../types/ha';
import { describeForecastInsight, precipitationNow } from './forecastInsight';

const NOW = new Date('2026-11-12T13:20:00');
const hour = (offset: number) => new Date(new Date('2026-11-12T13:00:00').getTime() + offset * 3600_000).toISOString();
const forecast = (entries: Partial<WeatherForecastEntry>[]): WeatherForecastEntry[] =>
  entries.map((entry, index) => ({ datetime: hour(index), ...entry }));

describe('describeForecastInsight', () => {
  it('says when the rain stops, from the first dry hour ahead', () => {
    const hourly = forecast([
      { condition: 'rainy', precipitationProbability: 90 },
      { condition: 'rainy', precipitationProbability: 80 },
      { condition: 'cloudy', precipitationProbability: 40 },
      { condition: 'cloudy', precipitationProbability: 20 },
    ]);
    expect(describeForecastInsight({ condition: 'rainy', hourly, now: NOW })).toEqual({ kind: 'rainStops', at: new Date(hour(3)) });
  });

  it('says it keeps raining when no dry hour comes', () => {
    const hourly = forecast(Array.from({ length: 6 }, () => ({ condition: 'pouring' })));
    expect(describeForecastInsight({ condition: 'pouring', hourly, now: NOW })).toEqual({ kind: 'rainContinues' });
  });

  it('says when the snow stops', () => {
    const hourly = forecast([{ condition: 'snowy' }, { condition: 'snowy' }, { condition: 'cloudy' }]);
    expect(describeForecastInsight({ condition: 'snowy', hourly, now: NOW })?.kind).toBe('snowStops');
  });

  it('says when rain, snow or a storm is likely to start, with its chance', () => {
    const rain = forecast([{ condition: 'cloudy' }, { condition: 'cloudy', precipitationProbability: 20 }, { condition: 'rainy', precipitationProbability: 60 }]);
    expect(describeForecastInsight({ condition: 'cloudy', hourly: rain, now: NOW })).toEqual({ kind: 'rainFrom', at: new Date(hour(2)), chance: 60 });
    const snow = forecast([{ condition: 'cloudy' }, { condition: 'snowy' }]);
    expect(describeForecastInsight({ condition: 'cloudy', hourly: snow, now: NOW })).toEqual({ kind: 'snowFrom', at: new Date(hour(1)) });
    const storm = forecast([{ condition: 'sunny' }, { condition: 'lightning-rainy', precipitationProbability: 80 }]);
    expect(describeForecastInsight({ condition: 'sunny', hourly: storm, now: NOW })?.kind).toBe('stormFrom');
  });

  it('says when a grey sky clears up', () => {
    const hourly = forecast([{ condition: 'cloudy' }, { condition: 'fog' }, { condition: 'partlycloudy' }]);
    expect(describeForecastInsight({ condition: 'fog', hourly, now: NOW })).toEqual({ kind: 'clearsUp', at: new Date(hour(2)) });
  });

  it('says when it gets much colder, in the unit shown', () => {
    const hourly = forecast([{ condition: 'sunny', temperature: 15 }, { condition: 'clear-night', temperature: 9 }, { condition: 'clear-night', temperature: 6 }]);
    expect(describeForecastInsight({ condition: 'sunny', hourly, temperature: 15, now: NOW })).toEqual({ kind: 'cooling', at: new Date(hour(2)), temperature: 6 });
    expect(describeForecastInsight({ condition: 'sunny', hourly, temperature: 12, now: NOW })).toBeNull();
  });

  it('says nothing without a forecast, or with nothing worth a line', () => {
    expect(describeForecastInsight({ condition: 'sunny', hourly: null, now: NOW })).toBeNull();
    const calm = forecast([{ condition: 'sunny', temperature: 15 }, { condition: 'sunny', temperature: 14 }]);
    expect(describeForecastInsight({ condition: 'sunny', hourly: calm, temperature: 16, now: NOW })).toBeNull();
  });

  it('looks only at hours still to come', () => {
    const hourly = [{ datetime: hour(-1), condition: 'sunny' }, ...forecast([{ condition: 'rainy' }, { condition: 'rainy' }, { condition: 'rainy' }, { condition: 'rainy' }])];
    expect(describeForecastInsight({ condition: 'rainy', hourly, now: NOW })).toEqual({ kind: 'rainContinues' });
  });
});

describe('precipitationNow', () => {
  it('reads the hour under way', () => {
    const hourly = forecast([{ condition: 'rainy', precipitation: 2.4 }, { condition: 'rainy', precipitation: 5 }]);
    expect(precipitationNow(hourly, NOW)).toBe(2.4);
    expect(precipitationNow(hourly, new Date(hour(5)))).toBeUndefined();
  });
});
