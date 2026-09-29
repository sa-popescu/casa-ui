import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState, MockEntityStateMap, MockWeatherForecastEntry } from '../../types/ha';

export type ForecastKind = 'hourly' | 'daily' | 'twice_daily';

// Home Assistant's WeatherEntityFeature bits, in the order the switch shows them.
const FORECAST_FEATURES: Array<[ForecastKind, number]> = [
  ['hourly', 2],
  ['daily', 1],
  ['twice_daily', 4],
];

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export type TemperatureUnit = 'C' | 'F';

// The unit the weather entity reports in: Home Assistant's `temperature_unit`
// ("°C", "°F"). Unknown means Celsius, the unit the old weather panel assumed.
export function weatherTemperatureUnit(entity: MockEntityState | undefined): TemperatureUnit {
  const raw = stringOf(entity?.rawAttributes?.temperature_unit);
  return raw && /f/i.test(raw) ? 'F' : 'C';
}

// A reading of the entity in the unit the weather card is set to show. No
// preference keeps Home Assistant's own unit.
export function toDisplayTemperature(value: number, from: TemperatureUnit, to: TemperatureUnit | undefined): number {
  if (!to || to === from) return value;
  return to === 'F' ? value * 1.8 + 32 : (value - 32) / 1.8;
}

// How many entries each forecast lists. The weather card's "forecast days"
// counts days only while the card shows the daily forecast; set to hourly,
// the same number counts hours on the card, which is too few for the detail.
export function forecastLimits(
  forecastDays: number | undefined,
  cardKind: string | null | undefined,
): Record<ForecastKind, number> {
  const days = cardKind !== 'hourly' && typeof forecastDays === 'number' && Number.isFinite(forecastDays)
    ? Math.min(7, Math.max(1, Math.round(forecastDays)))
    : undefined;
  return { hourly: 24, daily: days ?? 7, twice_daily: days !== undefined ? days * 2 : 10 };
}

// The forecast kinds the entity serves. Asking for another one fails in Home
// Assistant, so the switch never offers it.
export function forecastKinds(entity: MockEntityState | undefined): ForecastKind[] {
  const raw = entity?.rawAttributes?.supported_features ?? entity?.supportedFeatures;
  const features = numberOf(raw) ?? 0;
  return FORECAST_FEATURES.filter(([, bit]) => (features & bit) !== 0).map(([kind]) => kind);
}

// The kind the detail opens on: the one the Home layout asked for when the
// entity serves it, otherwise daily, otherwise whatever it serves.
export function initialForecastKind(kinds: ForecastKind[], preferred?: string | null): ForecastKind | null {
  if (preferred && kinds.includes(preferred as ForecastKind)) return preferred as ForecastKind;
  if (kinds.includes('daily')) return 'daily';
  return kinds[0] ?? null;
}

function sameDay(first: Date, second: Date) {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

export type WeatherNow = {
  condition: string;
  temperature?: number;
  apparent?: number;
  high?: number;
  low?: number;
};

// Current conditions from the entity alone, and today's range from the daily
// forecast when there is one. Nothing is made up: a missing value stays
// missing instead of showing a plausible number.
export function describeWeatherNow(
  entity: MockEntityState | undefined,
  daily: MockWeatherForecastEntry[] | null | undefined,
  now: Date = new Date(),
): WeatherNow {
  const attributes = entity?.rawAttributes;
  const today =
    daily?.find((entry) => {
      const date = entry.datetime ? new Date(entry.datetime) : null;
      return date !== null && Number.isFinite(date.getTime()) && sameDay(date, now);
    }) ?? undefined;
  return {
    condition: entity?.state ?? '',
    temperature: numberOf(attributes?.temperature) ?? numberOf(attributes?.native_temperature),
    apparent: numberOf(attributes?.apparent_temperature),
    high: today?.temperature,
    low: today?.templow,
  };
}

export type WeatherReadingId =
  | 'humidity'
  | 'pressure'
  | 'wind'
  | 'gusts'
  | 'visibility'
  | 'uv'
  | 'dewPoint'
  | 'clouds'
  | 'ozone';

export type WeatherReading = {
  id: WeatherReadingId;
  labelKey: TranslationKey;
  value: number;
  unit?: string;
  // Wind only: where it blows from, in degrees or as the service names it.
  bearing?: number | string;
};

const READINGS: Array<{ id: WeatherReadingId; key: string; labelKey: TranslationKey; unit?: string | ((attributes: Record<string, unknown>) => string | undefined) }> = [
  { id: 'humidity', key: 'humidity', labelKey: 'detail.weather.humidity', unit: '%' },
  { id: 'wind', key: 'wind_speed', labelKey: 'detail.weather.wind', unit: (attributes) => stringOf(attributes.wind_speed_unit) },
  { id: 'gusts', key: 'wind_gust_speed', labelKey: 'detail.weather.gusts', unit: (attributes) => stringOf(attributes.wind_speed_unit) },
  { id: 'pressure', key: 'pressure', labelKey: 'detail.weather.pressure', unit: (attributes) => stringOf(attributes.pressure_unit) },
  { id: 'uv', key: 'uv_index', labelKey: 'detail.weather.uv' },
  { id: 'clouds', key: 'cloud_coverage', labelKey: 'detail.weather.clouds', unit: '%' },
  { id: 'visibility', key: 'visibility', labelKey: 'detail.weather.visibility', unit: (attributes) => stringOf(attributes.visibility_unit) },
  { id: 'dewPoint', key: 'dew_point', labelKey: 'detail.weather.dewPoint', unit: '°' },
  { id: 'ozone', key: 'ozone', labelKey: 'detail.weather.ozone' },
];

// The readings a weather entity carries beyond the temperature, only those it
// actually reports.
export function weatherReadings(entity: MockEntityState | undefined): WeatherReading[] {
  const attributes = entity?.rawAttributes ?? {};
  const readings: WeatherReading[] = [];
  for (const reading of READINGS) {
    const value = numberOf(attributes[reading.key]);
    if (value === undefined) continue;
    const unit = typeof reading.unit === 'function' ? reading.unit(attributes) : reading.unit;
    const bearing = reading.id === 'wind' ? (numberOf(attributes.wind_bearing) ?? stringOf(attributes.wind_bearing)) : undefined;
    readings.push({ id: reading.id, labelKey: reading.labelKey, value, ...(unit ? { unit } : {}), ...(bearing !== undefined ? { bearing } : {}) });
  }
  return readings;
}

const COMPASS_KEYS: TranslationKey[] = [
  'detail.weather.dir.n',
  'detail.weather.dir.ne',
  'detail.weather.dir.e',
  'detail.weather.dir.se',
  'detail.weather.dir.s',
  'detail.weather.dir.sw',
  'detail.weather.dir.w',
  'detail.weather.dir.nw',
];

// 44° → north-east. A bearing the service already names ("NNE") is shown as is.
export function compassKey(bearing: number | string | undefined): TranslationKey | null {
  if (typeof bearing !== 'number' || !Number.isFinite(bearing)) return null;
  const normalized = ((bearing % 360) + 360) % 360;
  return COMPASS_KEYS[Math.round(normalized / 45) % 8];
}

export function uvLevelKey(value: number): TranslationKey {
  if (value < 3) return 'detail.weather.uv.low';
  if (value < 6) return 'detail.weather.uv.moderate';
  if (value < 8) return 'detail.weather.uv.high';
  if (value < 11) return 'detail.weather.uv.veryHigh';
  return 'detail.weather.uv.extreme';
}

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type FormatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;

// "14:00" for an hour, "Today" or "Wed" for a day, "Wed, night" for half a day.
export function forecastLabel(
  entry: MockWeatherForecastEntry,
  index: number,
  kind: ForecastKind,
  t: Translate,
  formatDate: FormatDate,
  now: Date = new Date(),
): string {
  const date = entry.datetime ? new Date(entry.datetime) : null;
  const valid = date !== null && Number.isFinite(date.getTime());
  if (kind === 'hourly') {
    return valid ? formatDate(date, { hour: '2-digit', minute: '2-digit' }) : String(index + 1);
  }
  const day = valid
    ? sameDay(date, now)
      ? t('detail.weather.today')
      : formatDate(date, { weekday: 'short' })
    : index === 0
      ? t('detail.weather.today')
      : String(index + 1);
  if (kind === 'twice_daily' && entry.isDaytime !== undefined) {
    return t(entry.isDaytime ? 'detail.weather.dayPart' : 'detail.weather.nightPart', { day });
  }
  return day;
}

// Sunrise and sunset from Home Assistant's sun entity, when it is set up.
export function sunTimes(states: MockEntityStateMap): { sunrise?: Date; sunset?: Date } {
  const attributes = states['sun.sun']?.rawAttributes;
  const read = (key: string) => {
    const raw = stringOf(attributes?.[key]);
    const date = raw ? new Date(raw) : null;
    return date && Number.isFinite(date.getTime()) ? date : undefined;
  };
  return { sunrise: read('next_rising'), sunset: read('next_setting') };
}
