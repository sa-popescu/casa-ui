import { findWeatherCompanions, type WeatherCompanionReading } from '../../../services/weatherEntityRanking';
import type { HaEntityState, HaEntityStateMap, WeatherForecastEntry } from '../../../types/ha';
import { MOON_SENSOR_IDS } from '../../weatherScene/moonPhase';
import {
  describeWeatherNow,
  sunTimes,
  toDisplayTemperature,
  weatherTemperatureUnit,
  type TemperatureUnit,
} from '../../detail/weatherModel';

/**
 * What Home's hero says about the weather: now, today's range, a row of
 * readings, the weather package's own extras (a riding forecast service's air, pollen, riding
 * score, road temperature and frost risk) and the next hours. Only what the
 * service reports; nothing is estimated.
 */

const HOUR_MS = 60 * 60 * 1000;
// Rain chance looks this far ahead in the hourly forecast.
const RAIN_WINDOW_HOURS = 12;
export const HOURLY_SLOTS = 24;

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function timeOf(entry: WeatherForecastEntry): number | null {
  if (!entry.datetime) return null;
  const time = new Date(entry.datetime).getTime();
  return Number.isFinite(time) ? time : null;
}

// Forecast hours from the one under way, oldest first.
function upcomingHours(hourly: readonly WeatherForecastEntry[] | null | undefined, now: Date) {
  return (hourly ?? []).filter((entry) => {
    const time = timeOf(entry);
    return time === null || time + HOUR_MS > now.getTime();
  });
}

function minutesOfDay(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

/**
 * Whether a moment falls between sunset and sunrise, from the times of day
 * Home Assistant's sun gives (the next rising and setting). Without them only
 * the service's own "clear-night" says night.
 */
export function isNightAt(date: Date, sun: { sunrise?: Date; sunset?: Date }): boolean | undefined {
  if (!sun.sunrise || !sun.sunset) return undefined;
  const minutes = minutesOfDay(date);
  return minutes < minutesOfDay(sun.sunrise) || minutes >= minutesOfDay(sun.sunset);
}

export type HeroSky = 'clear-day' | 'clear-night' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog' | 'none';

// The colour family of the hero, from the condition and the hour.
export function heroSky(condition: string | undefined, night: boolean): HeroSky {
  switch (condition) {
    case 'sunny':
      return night ? 'clear-night' : 'clear-day';
    case 'clear-night':
      return 'clear-night';
    case 'partlycloudy':
      return night ? 'clear-night' : 'clear-day';
    case 'cloudy':
    case 'windy':
    case 'windy-variant':
      return 'cloudy';
    case 'rainy':
    case 'pouring':
      return 'rain';
    case 'lightning':
    case 'lightning-rainy':
    case 'exceptional':
      return 'storm';
    case 'snowy':
    case 'snowy-rainy':
    case 'hail':
      return 'snow';
    case 'fog':
      return 'fog';
    default:
      return 'none';
  }
}

export type HeroWeather = {
  condition: string;
  night: boolean;
  // In the unit the weather card is set to.
  temperature?: number;
  apparent?: number;
  high?: number;
  low?: number;
  humidity?: number;
  wind?: { speed: number; unit: string; bearing?: number | string };
  rainChance?: { value: number; window: 'hours' | 'today' };
  uv?: number;
  sunrise?: Date;
  sunset?: Date;
};

export function describeHeroWeather({
  entity,
  states,
  daily,
  hourly,
  unit,
  now = new Date(),
}: {
  entity: HaEntityState | undefined;
  states: HaEntityStateMap;
  daily?: WeatherForecastEntry[] | null;
  hourly?: WeatherForecastEntry[] | null;
  unit?: TemperatureUnit;
  now?: Date;
}): HeroWeather {
  const attributes = entity?.rawAttributes ?? {};
  const weatherNow = describeWeatherNow(entity, daily, now);
  const sourceUnit = weatherTemperatureUnit(entity);
  const display = (value: number | undefined) => (value === undefined ? undefined : toDisplayTemperature(value, sourceUnit, unit));
  const sun = sunTimes(states);
  const sunState = states['sun.sun']?.state;
  const night = weatherNow.condition === 'clear-night' || (sunState ? sunState === 'below_horizon' : false);

  const windSpeed = numberOf(attributes.wind_speed);
  const windUnit = typeof attributes.wind_speed_unit === 'string' && attributes.wind_speed_unit.trim() ? attributes.wind_speed_unit.trim() : 'km/h';
  const rawBearing = attributes.wind_bearing;
  const bearing = numberOf(rawBearing) ?? (typeof rawBearing === 'string' && rawBearing.trim() ? rawBearing.trim() : undefined);

  const nextHours = upcomingHours(hourly, now).slice(0, RAIN_WINDOW_HOURS);
  const hourlyChances = nextHours.map((entry) => entry.precipitationProbability).filter((value): value is number => typeof value === 'number');
  const todayDaily = (daily ?? []).find((entry) => {
    const time = timeOf(entry);
    return time !== null && new Date(time).toDateString() === now.toDateString();
  });
  const rainChance = hourlyChances.length > 0
    ? { value: Math.max(...hourlyChances), window: 'hours' as const }
    : typeof todayDaily?.precipitationProbability === 'number'
      ? { value: todayDaily.precipitationProbability, window: 'today' as const }
      : undefined;

  return {
    condition: weatherNow.condition,
    night,
    temperature: display(weatherNow.temperature),
    apparent: display(weatherNow.apparent),
    high: display(weatherNow.high),
    low: display(weatherNow.low),
    humidity: numberOf(attributes.humidity),
    wind: windSpeed !== undefined ? { speed: windSpeed, unit: windUnit, ...(bearing !== undefined ? { bearing } : {}) } : undefined,
    rainChance,
    uv: numberOf(attributes.uv_index),
    sunrise: sun.sunrise,
    sunset: sun.sunset,
  };
}

export type HourlySlot = {
  key: string;
  time: Date | null;
  isNow: boolean;
  condition?: string;
  night: boolean;
  temperature?: number;
  rainChance?: number;
};

/**
 * The next hours for the strip under the hero: from the hour under way, at
 * most `limit`, each with its condition drawn for day or night.
 */
export function hourlySlots({
  hourly,
  states,
  unit,
  entity,
  now = new Date(),
  limit = HOURLY_SLOTS,
}: {
  hourly: readonly WeatherForecastEntry[] | null | undefined;
  states: HaEntityStateMap;
  unit?: TemperatureUnit;
  entity?: HaEntityState;
  now?: Date;
  limit?: number;
}): HourlySlot[] {
  const sun = sunTimes(states);
  const sourceUnit = weatherTemperatureUnit(entity);
  return upcomingHours(hourly, now)
    .slice(0, limit)
    .map((entry, index) => {
      const time = timeOf(entry);
      const date = time === null ? null : new Date(time);
      const byService = entry.isDaytime === undefined ? undefined : !entry.isDaytime;
      const bySun = date ? isNightAt(date, sun) : undefined;
      return {
        key: entry.datetime ?? String(index),
        time: date,
        isNow: date !== null && date.getTime() <= now.getTime() && date.getTime() + HOUR_MS > now.getTime(),
        condition: entry.condition,
        night: byService ?? bySun ?? entry.condition === 'clear-night',
        temperature: entry.temperature === undefined ? undefined : toDisplayTemperature(entry.temperature, sourceUnit, unit),
        rainChance: entry.precipitationProbability,
      };
    });
}

export type WeatherHighlightKind = 'frost' | 'alerts' | 'riding' | 'air' | 'pollen' | 'road';

export type WeatherHighlight = {
  entityId: string;
  kind: WeatherHighlightKind;
  label: string;
  reading: WeatherCompanionReading;
  // A word the service puts next to the number ("IDEAL" for a riding score).
  note?: string;
  warning: boolean;
};

const HIGHLIGHT_ORDER: WeatherHighlightKind[] = ['frost', 'alerts', 'riding', 'air', 'pollen', 'road'];

function highlightKind(entityId: string, entity: HaEntityState | undefined): WeatherHighlightKind | null {
  const suffix = entityId.slice(entityId.indexOf('.') + 1);
  const deviceClass = entity?.rawAttributes?.device_class;
  if (entityId.startsWith('binary_sensor.')) {
    return deviceClass === 'cold' || /(inghet|frost|ghiaccio|polei|gel_|(^|_)(ice|icy)(_|$))/.test(suffix) ? 'frost' : null;
  }
  if (/(alert|avertiz|warning)/.test(suffix)) return 'alerts';
  if (/(scor|score|riding)/.test(suffix)) return 'riding';
  if (deviceClass === 'aqi' || /(aqi|calitat|air_quality|qualita_aria)/.test(suffix)) return 'air';
  if (/(polen|pollen|pollin)/.test(suffix)) return 'pollen';
  if (/(asfalt|(^|_)road|pavement|strada)/.test(suffix)) return 'road';
  return null;
}

/**
 * The few extras of a weather package worth a chip on Home, most urgent
 * first: a frost risk or weather alerts, then the riding score, the air, the
 * pollen and the road temperature. Alerts show only while there are some.
 * The sensors are the weather's companions (sensor.ride_forecast_* for
 * weather.ride_forecast, see findWeatherCompanions), named as their owner named them.
 */
export function pickWeatherHighlights(
  weatherEntityId: string | null | undefined,
  states: HaEntityStateMap,
): WeatherHighlight[] {
  const objectId = weatherEntityId?.startsWith('weather.') ? weatherEntityId.slice('weather.'.length) : '';
  if (!objectId || !weatherEntityId) return [];
  const prefixes = [`sensor.${objectId}_`, `binary_sensor.${objectId}_`];
  // Only the kinds shown here, so the companions' own cap never drops one.
  const weatherEntity = states[weatherEntityId];
  const candidates: HaEntityStateMap = weatherEntity ? { [weatherEntityId]: weatherEntity } : {};
  for (const [entityId, entity] of Object.entries(states)) {
    if (prefixes.some((prefix) => entityId.startsWith(prefix)) && highlightKind(entityId, entity)) candidates[entityId] = entity;
  }

  const byKind = new Map<WeatherHighlightKind, WeatherHighlight>();
  for (const reading of findWeatherCompanions(weatherEntityId, candidates)) {
    const entity = states[reading.entityId];
    const kind = highlightKind(reading.entityId, entity);
    if (!kind || byKind.has(kind)) continue;
    if (kind === 'alerts' && !(reading.numericValue !== undefined && reading.numericValue > 0)) continue;
    if (!reading.isBinary && reading.numericValue === undefined && kind !== 'riding') continue;
    const rawNote = entity?.rawAttributes?.eticheta ?? entity?.rawAttributes?.label ?? entity?.rawAttributes?.rating;
    const note = kind === 'riding' && typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim() : undefined;
    byKind.set(kind, {
      entityId: reading.entityId,
      kind,
      label: reading.label,
      reading,
      ...(note ? { note } : {}),
      warning: (kind === 'frost' && reading.state === 'on') || kind === 'alerts',
    });
  }
  return HIGHLIGHT_ORDER.flatMap((kind) => {
    const highlight = byKind.get(kind);
    return highlight ? [highlight] : [];
  });
}

/**
 * The part of Home's states the hero reads: the weather, the sun and the
 * weather's companion sensors. The previous selection comes back while none
 * of them changed, so a lamp switching does not redraw the hero.
 */
export function selectHeroStates(
  states: HaEntityStateMap,
  weatherEntityId: string | null | undefined,
  previous?: HaEntityStateMap,
): HaEntityStateMap {
  const selected: HaEntityStateMap = {};
  // The sun, and the moon sensor and the home's zone for the scene's moon.
  for (const entityId of ['sun.sun', ...MOON_SENSOR_IDS, 'zone.home']) {
    if (states[entityId]) selected[entityId] = states[entityId];
  }
  const objectId = weatherEntityId?.startsWith('weather.') ? weatherEntityId.slice('weather.'.length) : '';
  if (weatherEntityId && objectId) {
    if (states[weatherEntityId]) selected[weatherEntityId] = states[weatherEntityId];
    const prefixes = [`sensor.${objectId}_`, `binary_sensor.${objectId}_`];
    for (const [entityId, entity] of Object.entries(states)) {
      if (prefixes.some((prefix) => entityId.startsWith(prefix))) selected[entityId] = entity;
    }
  }
  if (!previous) return selected;
  const keys = Object.keys(selected);
  if (keys.length !== Object.keys(previous).length) return selected;
  return keys.every((entityId) => previous[entityId] === selected[entityId]) ? previous : selected;
}
