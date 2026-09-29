import type { MockEntityState, MockEntityStateMap } from '../types/ha';
import { isEntityUnavailable } from './entityAvailability';

// Home Assistant WeatherEntityFeature: FORECAST_DAILY | FORECAST_HOURLY | FORECAST_TWICE_DAILY.
const WEATHER_FORECAST_FEATURES = 1 | 2 | 4;

// The readings the weather detail shows beyond the temperature.
const WEATHER_DETAIL_ATTRIBUTES = [
  'apparent_temperature',
  'humidity',
  'pressure',
  'wind_speed',
  'wind_bearing',
  'wind_gust_speed',
  'visibility',
  'uv_index',
  'dew_point',
  'cloud_coverage',
] as const;

function supportedFeatures(entity: MockEntityState) {
  const raw = entity.rawAttributes?.supported_features;
  if (typeof raw === 'number') return raw;
  return typeof entity.supportedFeatures === 'number' ? entity.supportedFeatures : 0;
}

/**
 * How much a weather entity can tell: serving a forecast weighs more than any
 * number of readings, since without one the detail's forecast stays empty.
 * An unavailable entity scores below every available one.
 */
export function scoreWeatherEntity(entityId: string, entity: MockEntityState | undefined) {
  if (!entity || isEntityUnavailable(entityId, entity.state)) return -1;
  const forecast = (supportedFeatures(entity) & WEATHER_FORECAST_FEATURES) !== 0 ? 100 : 0;
  const readings = WEATHER_DETAIL_ATTRIBUTES.filter((key) => {
    const value = entity.rawAttributes?.[key];
    return value !== undefined && value !== null && value !== '';
  }).length;
  return forecast + readings;
}

/**
 * The weather entity to show when none was chosen: a Home Assistant with
 * several weather integrations (OpenWeatherMap, Met.no, Apple Weather...)
 * used to get whichever came first, often one without a forecast. Ties keep
 * the alphabetical order, so the choice does not flip between loads.
 */
export function pickWeatherEntityId(states: MockEntityStateMap, preferredEntityId?: string | null) {
  const preferred = preferredEntityId?.trim();
  if (preferred && preferred.startsWith('weather.') && states[preferred]) return preferred;

  let best: string | null = null;
  let bestScore = -Infinity;
  Object.keys(states)
    .filter((entityId) => entityId.startsWith('weather.'))
    .sort()
    .forEach((entityId) => {
      const score = scoreWeatherEntity(entityId, states[entityId]);
      if (score > bestScore) {
        best = entityId;
        bestScore = score;
      }
    });
  return best;
}
