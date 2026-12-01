import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HaEntityStateMap, WeatherForecastEntry } from '../types/ha';
import { pickWeatherEntityId } from '../services/weatherEntityRanking';
import { useEntityStates } from './useHaEntities';
import { isRecord } from '../utils/values';

/**
 * The weather the Home chip and the weather detail show: the configured
 * weather entity (or the one that can say the most), and its forecasts of
 * every kind it serves, asked for every ten minutes.
 *
 * Nothing is made up: without a weather entity the source is 'unavailable',
 * without Home Assistant it is 'offline', and there is no forecast.
 */

export type WeatherForecastType = 'daily' | 'hourly' | 'twice_daily';
export type WeatherForecastsByType = Record<WeatherForecastType, WeatherForecastEntry[] | null>;
export type WeatherSource = 'ha' | 'unavailable' | 'offline';

type WeatherApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean },
) => Promise<TResponse | null>;

const EMPTY_FORECASTS: WeatherForecastsByType = { daily: null, hourly: null, twice_daily: null };

// Forecast kinds by WeatherEntityFeature bit.
const FORECAST_FEATURE_BITS: ReadonlyArray<readonly [WeatherForecastType, number]> = [
  ['daily', 1],
  ['hourly', 2],
  ['twice_daily', 4],
];

function readFirstNumber(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function readFirstString(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return undefined;
}

function readFirstBoolean(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true') return true;
      if (normalized === 'false') return false;
    }
  }
  return undefined;
}

function readFirstWindBearing(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : value.trim();
    }
  }
  return undefined;
}

export function parseForecastEntries(value: unknown): WeatherForecastEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((raw) => ({
      datetime: readFirstString(raw, ['datetime', 'date', 'time']),
      isDaytime: readFirstBoolean(raw, ['is_daytime', 'isDaytime']),
      condition: readFirstString(raw, ['condition', 'weather', 'state']),
      apparentTemperature: readFirstNumber(raw, ['apparent_temperature', 'native_apparent_temperature', 'feels_like', 'apparentTemperature']),
      cloudCoverage: readFirstNumber(raw, ['cloud_coverage', 'cloudCoverage']),
      dewPoint: readFirstNumber(raw, ['dew_point', 'native_dew_point', 'dewPoint']),
      humidity: readFirstNumber(raw, ['humidity']),
      pressure: readFirstNumber(raw, ['pressure']),
      temperature: readFirstNumber(raw, ['temperature', 'native_temperature', 'temp', 'max_temp', 'temperatureMax', 'high']),
      templow: readFirstNumber(raw, [
        'templow',
        'temperature_low',
        'native_templow',
        'native_temperature_low',
        'temp_low',
        'min_temp',
        'temperatureMin',
        'low',
      ]),
      uvIndex: readFirstNumber(raw, ['uv_index', 'uvIndex']),
      windBearing: readFirstWindBearing(raw, ['wind_bearing', 'windBearing']),
      windGustSpeed: readFirstNumber(raw, ['wind_gust_speed', 'windGustSpeed']),
      precipitation: readFirstNumber(raw, ['precipitation', 'precipitation_amount', 'rain', 'rainfall']),
      precipitationProbability: readFirstNumber(raw, [
        'precipitation_probability',
        'precipitationProbability',
        'probability_of_precipitation',
        'rain_probability',
        'pop',
      ]),
      windSpeed: readFirstNumber(raw, ['wind_speed', 'native_wind_speed', 'windspeed', 'windSpeed']),
    }));
}

// The forecast in any of the shapes weather/get_forecasts and the
// weather.get_forecasts service answer with.
function extractForecastPayload(response: unknown, entityId: string): unknown {
  if (!isRecord(response)) {
    return undefined;
  }
  const directEntity = response[entityId];
  if (isRecord(directEntity) && Object.prototype.hasOwnProperty.call(directEntity, 'forecast')) {
    return directEntity.forecast;
  }
  if (Object.prototype.hasOwnProperty.call(response, 'forecast')) {
    return response.forecast;
  }
  for (const key of ['service_response', 'response', 'result'] as const) {
    const extracted = extractForecastPayload(response[key], entityId);
    if (extracted !== undefined) {
      return extracted;
    }
  }
  return undefined;
}

async function requestForecast(
  callApi: WeatherApiCaller,
  entityId: string,
  forecastType: WeatherForecastType,
): Promise<WeatherForecastEntry[] | null> {
  const attempts: Array<Record<string, unknown>> = [
    { type: 'weather/get_forecasts', entity_ids: [entityId], forecast_type: forecastType },
    { type: 'weather/get_forecasts', entity_id: entityId, forecast_type: forecastType },
    {
      type: 'call_service',
      domain: 'weather',
      service: 'get_forecasts',
      service_data: { type: forecastType },
      target: { entity_id: [entityId] },
      return_response: true,
    },
    {
      type: 'call_service',
      domain: 'weather',
      service: 'get_forecasts',
      service_data: { type: forecastType, entity_id: entityId },
      return_response: true,
    },
  ];
  for (const message of attempts) {
    const response = await callApi<unknown>(message, { reportError: false });
    if (response === null) {
      continue;
    }
    const parsedEntries = parseForecastEntries(extractForecastPayload(response, entityId));
    if (parsedEntries.length > 0) {
      return parsedEntries;
    }
  }
  return null;
}

// The weather detail (always mounted with the board) and Home's hero both read
// the forecast. A request for one entity and kind, made through the same
// caller, is shared for a few minutes, so the second reader does not ask
// Home Assistant again. An answer without a forecast is not kept.
const SHARED_FORECAST_TTL_MS = 5 * 60 * 1000;
type SharedForecast = { at: number; promise: Promise<WeatherForecastEntry[] | null> };
const sharedForecasts = new WeakMap<WeatherApiCaller, Map<string, SharedForecast>>();

function sharedForecastRequest(callApi: WeatherApiCaller, entityId: string, forecastType: WeatherForecastType) {
  let byKey = sharedForecasts.get(callApi);
  if (!byKey) {
    byKey = new Map();
    sharedForecasts.set(callApi, byKey);
  }
  const key = `${entityId}|${forecastType}`;
  const now = Date.now();
  const shared = byKey.get(key);
  if (shared && now - shared.at < SHARED_FORECAST_TTL_MS) return shared.promise;
  const promise = requestForecast(callApi, entityId, forecastType);
  const entry = { at: now, promise };
  byKey.set(key, entry);
  const forget = () => {
    if (byKey?.get(key) === entry) byKey.delete(key);
  };
  promise.then((entries) => {
    if (!entries) forget();
  }, forget);
  return promise;
}

export function useWeatherForecast({
  preferredEntityId,
  isConnected,
  callApi,
}: {
  preferredEntityId?: string;
  isConnected: boolean;
  callApi?: WeatherApiCaller;
}) {
  const preferred = preferredEntityId?.trim();
  // The configured entity, else the one that can say the most (see
  // pickWeatherEntityId); re-read only when the pick itself changes.
  const pickSelector = useCallback(
    (states: HaEntityStateMap) => {
      if (!isConnected || !Object.keys(states).some((entityId) => entityId.startsWith('weather.'))) {
        return undefined;
      }
      return pickWeatherEntityId(states, preferred) ?? undefined;
    },
    [isConnected, preferred],
  );
  const resolvedEntityId = useEntityStates(pickSelector);

  // Forecast kinds the entity serves (WeatherEntityFeature bits). Asking for
  // one it does not serve fails in Home Assistant and fills its log with
  // errors every ten minutes. An unavailable entity (a template weather
  // while Home Assistant starts or reloads it) serves none yet: its features
  // come back with it, and the forecast is asked for then.
  const featuresSelector = useCallback(
    (states: HaEntityStateMap) => {
      const entity = resolvedEntityId ? states[resolvedEntityId] : undefined;
      if (!entity || entity.state === 'unavailable') return 0;
      return Number(entity.rawAttributes?.supported_features ?? 0) || 0;
    },
    [resolvedEntityId],
  );
  const resolvedFeatures = useEntityStates(featuresSelector);
  const supportedForecastTypes = useMemo(
    () => FORECAST_FEATURE_BITS.filter(([, bit]) => (resolvedFeatures & bit) !== 0).map(([kind]) => kind),
    [resolvedFeatures],
  );
  const presenceSelector = useCallback(
    (states: HaEntityStateMap) => Boolean(resolvedEntityId && states[resolvedEntityId]),
    [resolvedEntityId],
  );
  const hasLiveWeather = useEntityStates(presenceSelector);

  const [forecastsByType, setForecastsByType] = useState<WeatherForecastsByType>(EMPTY_FORECASTS);

  useEffect(() => {
    if (!isConnected || !resolvedEntityId || !callApi || supportedForecastTypes.length === 0) {
      setForecastsByType(EMPTY_FORECASTS);
      return;
    }

    let cancelled = false;
    const fetchLiveForecast = async () => {
      const nextByType: WeatherForecastsByType = { ...EMPTY_FORECASTS };
      await Promise.all(
        supportedForecastTypes.map(async (forecastType) => {
          const parsedEntries = await sharedForecastRequest(callApi, resolvedEntityId, forecastType);
          if (cancelled) {
            return;
          }
          nextByType[forecastType] = parsedEntries && parsedEntries.length > 0 ? parsedEntries : null;
        }),
      );
      if (!cancelled) {
        setForecastsByType(nextByType);
      }
    };

    void fetchLiveForecast();
    const refreshTimer = window.setInterval(() => void fetchLiveForecast(), 10 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [callApi, isConnected, resolvedEntityId, supportedForecastTypes]);

  const source: WeatherSource = hasLiveWeather ? 'ha' : isConnected ? 'unavailable' : 'offline';
  return {
    source,
    // The entity everything above comes from, while it is there.
    entityId: hasLiveWeather ? resolvedEntityId : undefined,
    forecastsByType,
  };
}
