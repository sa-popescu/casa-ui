import type { DashboardSection } from '../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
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
  'ozone',
] as const;

// Sensors shown under a weather entity at most, beyond its fixed set.
const MAX_COMPANIONS = 12;

function supportedFeatures(entity: HaEntityState) {
  const raw = entity.rawAttributes?.supported_features;
  if (typeof raw === 'number') return raw;
  return typeof entity.supportedFeatures === 'number' ? entity.supportedFeatures : 0;
}

/**
 * How much a weather entity can tell: serving a forecast weighs more than any
 * number of readings, since without one the detail's forecast stays empty.
 * An unavailable entity scores below every available one.
 */
export function scoreWeatherEntity(entityId: string, entity: HaEntityState | undefined) {
  if (!entity || isEntityUnavailable(entityId, entity.state)) return -1;
  const forecast = (supportedFeatures(entity) & WEATHER_FORECAST_FEATURES) !== 0 ? 100 : 0;
  const readings = WEATHER_DETAIL_ATTRIBUTES.filter((key) => {
    const value = entity.rawAttributes?.[key];
    return value !== undefined && value !== null && value !== '';
  }).length;
  return forecast + readings;
}

/**
 * The one section that configures the weather for the whole dashboard, read
 * by both the Home chip and the weather detail so they cannot disagree: a
 * section that names an entity wins over one that does not, and the greeting
 * with weather over a weather section.
 */
export function pickWeatherSection(sections: DashboardSection[]): DashboardSection | null {
  const candidates = [
    ...sections.filter((section) => section.kind === 'greeting' && (section.showWeather ?? false)),
    ...sections.filter((section) => section.kind === 'weather'),
  ];
  return candidates.find((section) => section.weatherEntityId?.trim()) ?? candidates[0] ?? null;
}

/**
 * The weather entity to show when none was chosen: a Home Assistant with
 * several weather integrations (OpenWeatherMap, Met.no, Apple Weather...)
 * used to get whichever came first, often one without a forecast. Ties keep
 * the alphabetical order, so the choice does not flip between loads.
 */
export function pickWeatherEntityId(states: HaEntityStateMap, preferredEntityId?: string | null): string | null {
  const preferred = preferredEntityId?.trim();
  const chosen = preferred && preferred.startsWith('weather.') ? states[preferred] : undefined;
  // The owner's choice wins while it answers. When it does not, the best
  // available entity fills in (see weatherStandInFor); with none available the
  // choice stays, so the detail says it is unavailable.
  if (preferred && chosen && scoreWeatherEntity(preferred, chosen) >= 0) return preferred;
  if (preferred && chosen) {
    const standIn = pickWeatherEntityId(states);
    return standIn && scoreWeatherEntity(standIn, states[standIn]) >= 0 ? standIn : preferred;
  }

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

/**
 * The name of the weather service the owner chose when another one is shown
 * in its place because it is not answering; null when the choice is shown.
 */
export function weatherStandInFor(
  states: HaEntityStateMap,
  preferredEntityId: string | null | undefined,
  shownEntityId: string | null | undefined,
) {
  const preferred = preferredEntityId?.trim();
  if (!preferred || !shownEntityId || preferred === shownEntityId) return null;
  const chosen = states[preferred];
  if (!chosen || scoreWeatherEntity(preferred, chosen) >= 0) return null;
  return friendlyName(chosen) || preferred;
}

export type WeatherCompanionReading = {
  entityId: string;
  label: string;
  state: string;
  numericValue?: number;
  unit?: string;
  isBinary: boolean;
};

function friendlyName(entity: HaEntityState | undefined) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' ? name.trim() : '';
}

/**
 * Sensors named after a weather entity (weather.ride_forecast → sensor.ride_forecast_*,
 * binary_sensor.ride_forecast_*): what a weather package measures beyond the fixed
 * set a weather entity carries, such as air quality, pollen or a riding score.
 * The weather's own name is dropped from each label, since the panel already
 * says it. Unavailable ones are left out.
 */
export function findWeatherCompanions(
  weatherEntityId: string | null | undefined,
  states: HaEntityStateMap,
): WeatherCompanionReading[] {
  const objectId = weatherEntityId?.startsWith('weather.') ? weatherEntityId.slice('weather.'.length) : '';
  if (!objectId) return [];
  const weatherName = friendlyName(states[weatherEntityId as string]);
  const prefixes = [`sensor.${objectId}_`, `binary_sensor.${objectId}_`];

  const companions: WeatherCompanionReading[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (companions.length >= MAX_COMPANIONS) break;
    if (!prefixes.some((prefix) => entityId.startsWith(prefix))) continue;
    if (!entity || isEntityUnavailable(entityId, entity.state) || entity.state === 'unknown') continue;
    const fullName = friendlyName(entity) || entityId;
    const shortName =
      weatherName && fullName.toLowerCase().startsWith(weatherName.toLowerCase())
        ? fullName.slice(weatherName.length).trim()
        : fullName;
    const label = shortName ? shortName.charAt(0).toUpperCase() + shortName.slice(1) : fullName;
    const numeric = Number(entity.state);
    const unit = entity.rawAttributes?.unit_of_measurement;
    companions.push({
      entityId,
      label,
      state: entity.state,
      ...(entity.state.trim() !== '' && Number.isFinite(numeric) ? { numericValue: numeric } : {}),
      ...(typeof unit === 'string' && unit ? { unit } : {}),
      isBinary: entityId.startsWith('binary_sensor.'),
    });
  }
  return companions;
}
