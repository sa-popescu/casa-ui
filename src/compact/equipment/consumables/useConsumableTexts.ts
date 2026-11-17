import { useCallback, useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { Consumable } from '../profiles/profileTypes';
import type { ConsumableState, ReplacedEntry } from './consumableModel';

/**
 * How a consumable is said, the same on its block, on the card and in the
 * Activity inbox: what is left or how long it has been due, the interval,
 * who replaced it and when.
 */

const DAY = 24 * 60 * 60 * 1000;
// Under two months a time left is counted in days, then in months.
const MONTH_DAYS = 30.44;

const EVERY_KEYS: Record<NonNullable<Consumable['every']>['unit'], TranslationKey> = {
  days: 'equipment.consumables.every.days',
  weeks: 'equipment.consumables.every.weeks',
  months: 'equipment.consumables.every.months',
};

/** Whole days from one moment to the next, by the calendar where the screen is. */
function daysBetween(from: number, to: number) {
  const start = new Date(from);
  const end = new Date(to);
  start.setHours(12, 0, 0, 0);
  end.setHours(12, 0, 0, 0);
  return Math.round((end.getTime() - start.getTime()) / DAY);
}

export function useConsumableTexts() {
  const { t, formatDate } = useI18n();

  const day = useCallback(
    (ms: number, now: number) =>
      formatDate(ms, new Date(ms).getFullYear() === new Date(now).getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' }),
    [formatDate],
  );

  return useMemo(() => {
    /** "12 days left", "5 months left", "Due today", "Due for 3 days". */
    const timing = (state: Extract<ConsumableState, { measure: 'time'; dueAt: number }>, now: number) => {
      if (state.level === 'due') {
        const since = daysBetween(state.dueAt, now);
        return since <= 0 ? t('equipment.consumables.dueToday') : t('equipment.consumables.dueSince', { count: since });
      }
      const days = Math.max(1, daysBetween(now, state.dueAt));
      return days < 60 ? t('equipment.consumables.left.days', { count: days }) : t('equipment.consumables.left.months', { count: Math.round(days / MONTH_DAYS) });
    };
    const every = (interval: NonNullable<Consumable['every']>) => t(EVERY_KEYS[interval.unit], { count: interval.amount });
    const replaced = (entry: ReplacedEntry, now: number) =>
      entry.by ? t('equipment.consumables.replacedBy', { date: day(entry.at, now), name: entry.by }) : t('equipment.consumables.replacedOn', { date: day(entry.at, now) });
    /** The card's warning while it is due; null otherwise. */
    const attention = (name: string, state: ConsumableState, now: number) => {
      if (state.level !== 'due') return null;
      if (state.measure === 'sensor') return t('equipment.consumables.attention.due', { name });
      const since = daysBetween(state.dueAt, now);
      return since <= 0 ? t('equipment.consumables.attention.dueToday', { name }) : t('equipment.consumables.attention.dueSince', { name, count: since });
    };
    return { timing, every, replaced, attention, day };
  }, [day, t]);
}
