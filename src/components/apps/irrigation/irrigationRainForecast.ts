// The chance of rain a weather entity forecasts, and the day it is for.

import { clamp } from '../../../utils/values';
import type { IrrigationEntityState } from './irrigationConfigurationModel';
import { toNumberOrUndefined } from './irrigationValueReaders';

function formatForecastDayLabel(datetime: unknown, locale: string, nowDate = new Date()) {
  const today = () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
  if (typeof datetime !== 'string' || !datetime.trim()) {
    return today();
  }
  const candidateDate = new Date(datetime);
  if (Number.isNaN(candidateDate.getTime())) {
    return today();
  }

  const startOfToday = new Date(nowDate);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfCandidate = new Date(candidateDate);
  startOfCandidate.setHours(0, 0, 0, 0);
  const daysDistance = Math.round((startOfCandidate.getTime() - startOfToday.getTime()) / 86400000);

  if (daysDistance <= 0) {
    return today();
  }
  if (daysDistance === 1) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(1, 'day');
  }
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(candidateDate);
}

/** `entry?.[key]` for a forecast entry whose shape nobody has checked. */
function fieldOf(entry: unknown, key: string): unknown {
  if (entry === null || entry === undefined) {
    return undefined;
  }
  return (entry as Record<string, unknown>)[key];
}

export function resolveRainForecastInfo(weatherEntity: IrrigationEntityState | null | undefined, locale: string) {
  if (!weatherEntity || typeof weatherEntity !== 'object') {
    return null;
  }

  const ownForecast = weatherEntity.forecast;
  const attributesForecast = weatherEntity?.rawAttributes?.forecast;
  const forecastEntries: unknown[] = Array.isArray(ownForecast)
    ? ownForecast
    : Array.isArray(attributesForecast)
      ? attributesForecast
      : [];
  const entryWithProbability = forecastEntries.find((entry) => {
    const probability = toNumberOrUndefined(
      fieldOf(entry, 'precipitationProbability') ?? fieldOf(entry, 'precipitation_probability'),
    );
    return probability !== undefined;
  });
  const fallbackEntry = forecastEntries.find((entry) => {
    const precipitation = toNumberOrUndefined(fieldOf(entry, 'precipitation'));
    return precipitation !== undefined;
  });

  const resolvedValue =
    toNumberOrUndefined(
      fieldOf(entryWithProbability, 'precipitationProbability') ??
        fieldOf(entryWithProbability, 'precipitation_probability'),
    ) ??
    toNumberOrUndefined(weatherEntity?.rawAttributes?.precipitation_probability) ??
    toNumberOrUndefined(fieldOf(fallbackEntry, 'precipitation'));

  if (resolvedValue === undefined) {
    return null;
  }

  const dayLabel = formatForecastDayLabel(
    fieldOf(entryWithProbability, 'datetime') ?? fieldOf(fallbackEntry, 'datetime'),
    locale,
  );
  return {
    probability: clamp(Math.round(resolvedValue), 0, 100),
    dayLabel,
  };
}
