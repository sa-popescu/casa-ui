// A zone's weekly schedule as plain values: which weekday tokens and start
// times are valid, when the next run falls, and how that moment is worded.

import type { IrrigationTranslate } from './irrigationWorkspaceTypes';

export const IRRIGATION_WEEKDAY_TOKENS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const IRRIGATION_JS_DAY_TO_TOKEN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function isValidTimeToken(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

export function normalizeWeekdays(days: unknown, fallback: string[] = []) {
  const source: unknown[] = Array.isArray(days) ? days : [];
  const normalized = source
    .map((day) => `${day ?? ''}`.trim().toLowerCase())
    .filter((day) => IRRIGATION_WEEKDAY_TOKENS.includes(day));
  const unique = Array.from(new Set(normalized));
  if (unique.length > 0) {
    return unique;
  }
  return [...fallback];
}

export function normalizeStartTimes(startTimes: unknown, fallback: string[] = []) {
  const source: unknown[] = Array.isArray(startTimes) ? startTimes : [];
  const normalized = source
    .map((time) => `${time ?? ''}`.trim())
    .filter((time) => isValidTimeToken(time));
  const unique = Array.from(new Set(normalized));
  if (unique.length > 0) {
    return unique;
  }
  return [...fallback];
}

export function findNextIrrigationSlot(days: unknown, startTimes: unknown, nowDate = new Date()) {
  const normalizedDays = normalizeWeekdays(days, []);
  const normalizedTimes = normalizeStartTimes(startTimes, []);

  if (normalizedDays.length === 0 || normalizedTimes.length === 0) {
    return null;
  }

  const sortedTimes = [...normalizedTimes].sort((first, second) => first.localeCompare(second));

  for (let offset = 0; offset <= 13; offset += 1) {
    const baseDate = new Date(nowDate);
    baseDate.setHours(0, 0, 0, 0);
    baseDate.setDate(baseDate.getDate() + offset);
    const dayToken = IRRIGATION_JS_DAY_TO_TOKEN[baseDate.getDay()];

    if (dayToken === undefined || !normalizedDays.includes(dayToken)) {
      continue;
    }

    for (const timeToken of sortedTimes) {
      if (!isValidTimeToken(timeToken)) {
        continue;
      }
      const [hoursText, minutesText] = timeToken.split(':');
      const hours = Number.parseInt(hoursText ?? '', 10);
      const minutes = Number.parseInt(minutesText ?? '', 10);
      const candidateDate = new Date(baseDate);
      candidateDate.setHours(hours, minutes, 0, 0);
      if (candidateDate > nowDate) {
        return {
          date: candidateDate,
          dayToken,
          timeToken,
        };
      }
    }
  }

  return null;
}

export function formatNextIrrigationLabel(
  days: unknown,
  startTimes: unknown,
  nowDate = new Date(),
  locale = 'en',
  t?: IrrigationTranslate,
) {
  const nextSlot = findNextIrrigationSlot(days, startTimes, nowDate);
  if (!nextSlot) {
    return t ? t('irrigation.notScheduled') : 'not scheduled';
  }

  const startOfToday = new Date(nowDate);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfSlotDay = new Date(nextSlot.date);
  startOfSlotDay.setHours(0, 0, 0, 0);
  const daysDistance = Math.round((startOfSlotDay.getTime() - startOfToday.getTime()) / 86400000);

  if (daysDistance === 0) {
    return `${new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day')} ${nextSlot.timeToken}`;
  }
  if (daysDistance === 1) {
    return `${new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(1, 'day')} ${nextSlot.timeToken}`;
  }
  return `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(nextSlot.date)} ${nextSlot.timeToken}`;
}
