import { DEFAULT_LOCALE, translateForLocale, type AppLocale } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { COMMAND_TIMEOUTS } from './commandFeedbackModel';

export const VACUUM_COMMAND_TTL_MS = COMMAND_TIMEOUTS.vacuum;
// Returning to the dock is the one vacuum command that is a journey rather than
// a state change, and it is measured in minutes, not seconds.
export const VACUUM_RETURN_TO_BASE_TTL_MS = COMMAND_TIMEOUTS.vacuumReturnToBase;

export function normalizeVacuumState(value: string | undefined) {
  const normalized = (value ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!normalized) {
    return 'unknown';
  }
  if (normalized === 'returning_to_base') {
    return 'returning';
  }
  if (normalized === 'charging') {
    return 'docked';
  }
  return normalized;
}

const VACUUM_STATE_KEYS: Record<string, TranslationKey> = {
  cleaning: 'vacuum.state.cleaning',
  paused: 'vacuum.state.paused',
  returning: 'vacuum.state.returning',
  docked: 'vacuum.state.docked',
  idle: 'vacuum.state.idle',
  error: 'vacuum.state.error',
  unavailable: 'vacuum.state.unavailable',
};

// Callers outside a component pass the active locale explicitly; the default
// keeps the English source string rather than silently falling back to Italian.
export function translateVacuumState(state: string, locale: AppLocale = DEFAULT_LOCALE) {
  return translateForLocale(locale, VACUUM_STATE_KEYS[state] ?? 'vacuum.state.unknown');
}
