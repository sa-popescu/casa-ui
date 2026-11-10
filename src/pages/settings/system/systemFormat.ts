// How the System page writes its readings: dates, durations, percentages,
// round trips, data sizes and rates, each in the current language. No React
// here; the translation and number functions come in as arguments.

import type { HaEntityState } from '../../../types/ha';
import { entityUnit, isUsableState, parseNumericState } from '../systemSensors/sensorEntityRead';
import { formatDataRate, formatDataSize } from '../systemSensors/dataFormat';
import type { SystemSensorMatch } from '../systemSensors/systemSensorKinds';
import { normalizeText, type FormatNumber, type Translate } from '../settingsText';

// A reading for display; null when the sensor has nothing usable to show, so
// the caller can leave it out rather than print a raw state.
export function formatEntityValue(entity: HaEntityState, formatNumber: FormatNumber): string | null {
  const value = parseNumericState(entity);
  if (value === null) {
    return isUsableState(entity) ? normalizeText(entity.state) || null : null;
  }
  const rounded = formatNumber(value, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1 });
  return `${rounded}${entity.unit ? ` ${entity.unit}` : ''}`;
}

export function formatDateTime(value: Date, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

export function formatDurationFromMs(deltaMs: number, t: Translate) {
  const totalMinutes = Math.max(0, Math.floor(deltaMs / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return t('settings.system.durationDays', { days, hours });
  }
  if (hours > 0) {
    return t('settings.system.durationHours', { hours, minutes });
  }
  return t('settings.system.durationMinutes', { minutes });
}

export function formatPercent(value: number, formatNumber: FormatNumber) {
  return `${formatNumber(value, { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;
}

// A single-digit round trip loses its meaning when rounded to whole ms.
export function formatLatency(ms: number, formatNumber: FormatNumber) {
  return `${formatNumber(ms, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
}

export function sizeLabel(match: SystemSensorMatch | null, locale: string): string | null {
  const value = match ? parseNumericState(match.entity) : null;
  return match && value !== null ? formatDataSize(value, entityUnit(match.entity), locale) : null;
}

export function rateLabel(match: SystemSensorMatch | null, locale: string): string | null {
  const value = match ? parseNumericState(match.entity) : null;
  return match && value !== null ? formatDataRate(value, entityUnit(match.entity), locale) : null;
}

export function usageHint(
  used: SystemSensorMatch | null,
  free: SystemSensorMatch | null,
  locale: string,
): string | undefined {
  const usedValue = used ? parseNumericState(used.entity) : null;
  const freeValue = free ? parseNumericState(free.entity) : null;
  if (!used || !free || usedValue === null || freeValue === null) {
    return undefined;
  }
  const unit = entityUnit(used.entity);
  if (entityUnit(free.entity) !== unit) {
    return undefined;
  }
  return `${formatDataSize(usedValue, unit, locale)} / ${formatDataSize(usedValue + freeValue, unit, locale)}`;
}
