import { sanitizeDynamicUrl } from '../security/safeUrl';
import type { WeatherForecastEntry } from '../types/ha';
import { normalizeHassUrl } from './haLive';

/**
 * Readers for the attributes Home Assistant sends with a state: each takes
 * a value of unknown shape and gives the typed one, or undefined when it is
 * not what was expected. Used by haEntityMapping.ts.
 */

export function toStringOrUndefined(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function toNumberOrUndefined(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().replace(',', '.');
    const isStrictNumeric = /^[-+]?\d+(?:\.\d+)?$/.test(normalized);
    if (!isStrictNumeric) {
      return undefined;
    }

    const parsed = Number.parseFloat(normalized);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}

export function toPercentFromBrightness(value: unknown) {
  const brightness = toNumberOrUndefined(value);
  if (brightness === undefined) {
    return undefined;
  }

  // Home Assistant brightness is usually 0..255.
  if (brightness > 1 && brightness <= 255) {
    return Math.max(0, Math.min(100, Math.round((brightness / 255) * 100)));
  }

  return Math.max(0, Math.min(100, Math.round(brightness)));
}

export function resolveEntityPicture(hassUrl: string, picture: string | undefined) {
  if (!picture) {
    return undefined;
  }

  const normalizedHassUrl = normalizeHassUrl(hassUrl);
  if (!normalizedHassUrl) return undefined;
  return sanitizeDynamicUrl(picture, 'image', {
    baseUrl: `${normalizedHassUrl}/`,
    allowedOrigins: [normalizedHassUrl],
  });
}

export function toForecastEntries(value: unknown): WeatherForecastEntry[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const entries: WeatherForecastEntry[] = [];
  value.forEach((item) => {
    if (!item || typeof item !== 'object') {
      return;
    }

    const raw = item as Record<string, unknown>;
    const readString = (keys: string[]) => {
      for (const key of keys) {
        const candidate = raw[key];
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          return candidate;
        }
      }
      return undefined;
    };
    const readNumber = (keys: string[]) => {
      for (const key of keys) {
        const numeric = toNumberOrUndefined(raw[key]);
        if (numeric !== undefined) {
          return numeric;
        }
      }
      return undefined;
    };
    const readBoolean = (keys: string[]) => {
      for (const key of keys) {
        const candidate = raw[key];
        if (typeof candidate === 'boolean') {
          return candidate;
        }
        if (typeof candidate === 'string') {
          const normalized = candidate.trim().toLowerCase();
          if (normalized === 'true') {
            return true;
          }
          if (normalized === 'false') {
            return false;
          }
        }
      }
      return undefined;
    };
    const readWindBearing = (keys: string[]) => {
      for (const key of keys) {
        const candidate = raw[key];
        if (typeof candidate === 'number' && Number.isFinite(candidate)) {
          return candidate;
        }
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          const parsed = Number.parseFloat(candidate);
          return Number.isFinite(parsed) ? parsed : candidate.trim();
        }
      }
      return undefined;
    };
    entries.push({
      datetime: readString(['datetime', 'date', 'time']),
      isDaytime: readBoolean(['is_daytime', 'isDaytime']),
      condition: readString(['condition', 'weather', 'state']),
      apparentTemperature: readNumber([
        'apparent_temperature',
        'native_apparent_temperature',
        'feels_like',
        'apparentTemperature',
      ]),
      cloudCoverage: readNumber(['cloud_coverage', 'cloudCoverage']),
      dewPoint: readNumber(['dew_point', 'native_dew_point', 'dewPoint']),
      humidity: readNumber(['humidity']),
      pressure: readNumber(['pressure']),
      temperature: readNumber([
        'temperature',
        'native_temperature',
        'temp',
        'max_temp',
        'temperatureMax',
        'high',
      ]),
      templow: readNumber([
        'templow',
        'temperature_low',
        'native_templow',
        'native_temperature_low',
        'temp_low',
        'min_temp',
        'temperatureMin',
        'low',
      ]),
      uvIndex: readNumber(['uv_index', 'uvIndex']),
      windBearing: readWindBearing(['wind_bearing', 'windBearing']),
      windGustSpeed: readNumber(['wind_gust_speed', 'windGustSpeed']),
      precipitation: readNumber([
        'precipitation',
        'precipitation_amount',
        'rain',
        'rainfall',
      ]),
      precipitationProbability: readNumber([
        'precipitation_probability',
        'precipitationProbability',
        'probability_of_precipitation',
        'rain_probability',
        'pop',
      ]),
      windSpeed: readNumber([
        'wind_speed',
        'native_wind_speed',
        'windspeed',
        'windSpeed',
      ]),
    });
  });

  return entries.length > 0 ? entries : undefined;
}

export function toStringArrayOrUndefined(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const entries = value
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter((entry) => entry.length > 0);

  return entries.length > 0 ? entries : undefined;
}

export function toPercentFromUnitRange(value: unknown) {
  const numericValue = toNumberOrUndefined(value);
  if (numericValue === undefined) {
    return undefined;
  }

  if (numericValue >= 0 && numericValue <= 1) {
    return Math.max(0, Math.min(100, Math.round(numericValue * 100)));
  }

  return Math.max(0, Math.min(100, Math.round(numericValue)));
}

export function toNumberTuple2(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length < 2) {
    return undefined;
  }
  const first = toNumberOrUndefined(value[0]);
  const second = toNumberOrUndefined(value[1]);
  if (first === undefined || second === undefined) {
    return undefined;
  }
  return [first, second];
}

export function toNumberTuple3(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 3) {
    return undefined;
  }
  const first = toNumberOrUndefined(value[0]);
  const second = toNumberOrUndefined(value[1]);
  const third = toNumberOrUndefined(value[2]);
  if (first === undefined || second === undefined || third === undefined) {
    return undefined;
  }
  return [first, second, third];
}

export function toNumberTuple4(value: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 4) {
    return undefined;
  }
  const first = toNumberOrUndefined(value[0]);
  const second = toNumberOrUndefined(value[1]);
  const third = toNumberOrUndefined(value[2]);
  const fourth = toNumberOrUndefined(value[3]);
  if (first === undefined || second === undefined || third === undefined || fourth === undefined) {
    return undefined;
  }
  return [first, second, third, fourth];
}

export function toNumberTuple5(value: unknown): [number, number, number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 5) {
    return undefined;
  }
  const first = toNumberOrUndefined(value[0]);
  const second = toNumberOrUndefined(value[1]);
  const third = toNumberOrUndefined(value[2]);
  const fourth = toNumberOrUndefined(value[3]);
  const fifth = toNumberOrUndefined(value[4]);
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    fifth === undefined
  ) {
    return undefined;
  }
  return [first, second, third, fourth, fifth];
}

export function toTimestampMsOrUndefined(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value > 1e12 ? value : value * 1000);
  }
  if (typeof value === 'string') {
    const parsedDate = Date.parse(value);
    if (Number.isFinite(parsedDate)) {
      return parsedDate;
    }
    const numeric = Number.parseFloat(value);
    if (Number.isFinite(numeric)) {
      return Math.round(numeric > 1e12 ? numeric : numeric * 1000);
    }
  }
  return undefined;
}
