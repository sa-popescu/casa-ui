import type { TranslationKey } from '../../../i18n/translations';

/**
 * The words at the top of Home: a greeting that follows the time of day and
 * the first name of whoever is looking.
 */

export type GreetingPeriod = 'morning' | 'afternoon' | 'evening' | 'night';

const GREETING_KEYS: Record<GreetingPeriod, TranslationKey> = {
  morning: 'homeHero.greeting.morning',
  afternoon: 'homeHero.greeting.afternoon',
  evening: 'homeHero.greeting.evening',
  night: 'homeHero.greeting.night',
};

/**
 * Morning from 5:00, afternoon from 12:00, evening from 18:00 and night from
 * 22:00, in the device's own time zone.
 */
export function greetingPeriod(date: Date): GreetingPeriod {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'night';
}

export function greetingKey(date: Date): TranslationKey {
  return GREETING_KEYS[greetingPeriod(date)];
}

/**
 * "Andrei Popescu" → "Andrei". An e-mail address stands for its local part
 * ("andrei.popescu@…" → "Andrei"), and a user name without letters is no name.
 */
export function firstName(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '';
  const local = trimmed.includes('@') ? trimmed.slice(0, trimmed.indexOf('@')) : trimmed;
  const first = local.split(/[\s._]+/).find((part) => /\p{L}/u.test(part)) ?? '';
  if (!first) return '';
  return first.charAt(0).toLocaleUpperCase() + first.slice(1);
}
