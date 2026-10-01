import type { TranslationParameters } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaLogbookEvent } from '../../../services/haIdentityPresentation';
import { normalizeAlarmState } from '../../../utils/alarmUtils';
import { normalizeLower, toFiniteNumber, toTimestampMs, toTrimmedString } from './mainBoardValueUtils';
import { normalizeLockState } from './securityCommandModel';

/**
 * The recent changes of a lock or an alarm panel, from Home Assistant's
 * logbook, for their compact detail.
 */

// Helper functions defined outside components receive the translator as a
// parameter, because hooks can only be called inside components.
export type SurfaceTranslate = (key: TranslationKey, parameters?: TranslationParameters) => string;

export const HA_ACTIVITY_REFRESH_MS = 30000;
export const DEFAULT_ACTIVITY_WINDOW_HOURS = 24;
export const DEFAULT_ACTIVITY_MAX_ENTRIES = 6;
const MIN_ACTIVITY_WINDOW_HOURS = 1;
const MAX_ACTIVITY_WINDOW_HOURS = 168;
const MIN_ACTIVITY_MAX_ENTRIES = 1;
const MAX_ACTIVITY_MAX_ENTRIES = 30;

export type ActivityTimelineEntry = {
  id: string;
  text: string;
  timestampMs: number;
  actor: string;
  entityId: string | undefined;
  // The phrase chosen for the change; the compact details show it short.
  verbKey: TranslationKey;
};

export type ActivityTimelineStatus = 'idle' | 'loading' | 'available' | 'empty' | 'unavailable' | 'offline';

export function resolveActivityWindowHours(value: unknown) {
  const parsed = toFiniteNumber(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_ACTIVITY_WINDOW_HOURS;
  }
  return Math.max(MIN_ACTIVITY_WINDOW_HOURS, Math.min(MAX_ACTIVITY_WINDOW_HOURS, Math.round(parsed as number)));
}

export function resolveActivityMaxEntries(value: unknown) {
  const parsed = toFiniteNumber(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_ACTIVITY_MAX_ENTRIES;
  }
  return Math.max(MIN_ACTIVITY_MAX_ENTRIES, Math.min(MAX_ACTIVITY_MAX_ENTRIES, Math.round(parsed as number)));
}

function formatActivityTimeLabel(timestampMs: number, locale?: string) {
  return new Date(timestampMs).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function resolveActivityActor(
  event: HaLogbookEvent,
  userNamesById: Record<string, string>,
  fallbackActor?: string,
) {
  const directUserName =
    toTrimmedString(event.context_user_name) ??
    toTrimmedString(event.user_name) ??
    toTrimmedString(event.context?.user_name);
  if (directUserName) {
    return directUserName;
  }
  const contextUserId =
    toTrimmedString(event.context_user_id) ??
    toTrimmedString(event.user_id) ??
    toTrimmedString(event.context?.user_id);
  if (contextUserId && userNamesById[contextUserId]) {
    return userNamesById[contextUserId];
  }
  return fallbackActor?.trim() || '';
}

export function resolveLockActivityVerbKey(event: HaLogbookEvent): TranslationKey {
  const normalizedState = normalizeLockState(toTrimmedString(event.state));
  const message = normalizeLower(toTrimmedString(event.message));
  if (
    normalizedState === 'unlocked' ||
    normalizedState === 'unlocking' ||
    message.includes('unlock') ||
    message.includes('sblocc')
  ) {
    return 'surface.logbook.lock.unlocked';
  }
  if (
    normalizedState === 'locked' ||
    normalizedState === 'locking' ||
    message.includes(' locked') ||
    message.startsWith('locked') ||
    message.includes(' blocc')
  ) {
    return 'surface.logbook.lock.locked';
  }
  if (normalizedState === 'open' || message.includes(' open')) {
    return 'surface.logbook.lock.opened';
  }
  // These compare against Home Assistant logbook text, which is not ours to
  // translate; both the Italian and English wordings are matched on purpose.
  if (normalizedState === 'unavailable' || message.includes('non disponibile') || message.includes('unavailable')) {
    return 'surface.logbook.lock.unavailable';
  }
  return 'surface.logbook.lock.updated';
}

export function resolveAlarmActivityVerbKey(event: HaLogbookEvent): TranslationKey {
  const normalizedState = normalizeAlarmState(toTrimmedString(event.state));
  const message = normalizeLower(toTrimmedString(event.message));
  if (normalizedState === 'disarmed' || message.includes('disarm') || message.includes('disinser')) {
    return 'surface.logbook.alarm.disarmed';
  }
  if (normalizedState === 'armed_home' || message.includes('armed_home') || message.includes('arm home')) {
    return 'surface.logbook.alarm.armedHome';
  }
  if (normalizedState === 'armed_away' || message.includes('armed_away') || message.includes('arm away')) {
    return 'surface.logbook.alarm.armedAway';
  }
  if (normalizedState === 'armed_night' || message.includes('armed_night') || message.includes('arm night')) {
    return 'surface.logbook.alarm.armedNight';
  }
  if (normalizedState === 'armed_vacation' || message.includes('armed_vacation') || message.includes('vacation')) {
    return 'surface.logbook.alarm.armedVacation';
  }
  if (
    normalizedState === 'armed_custom_bypass' ||
    message.includes('custom_bypass') ||
    message.includes('bypass')
  ) {
    return 'surface.logbook.alarm.armedCustomBypass';
  }
  if (normalizedState === 'triggered' || message.includes('trigger')) {
    return 'surface.logbook.alarm.triggered';
  }
  if (normalizedState === 'arming' || normalizedState === 'pending') {
    return 'surface.logbook.alarm.arming';
  }
  if (normalizedState === 'disarming') {
    return 'surface.logbook.alarm.disarming';
  }
  return 'surface.logbook.alarm.updated';
}

// One translated sentence per event, so every language decides its own word
// order. Actor, entity name and time come from Home Assistant and stay verbatim.
export function resolveLogbookEntryText(
  t: SurfaceTranslate,
  locale: string,
  verbKey: TranslationKey,
  actor: string,
  entityName: string,
  timestampMs: number,
) {
  return t(verbKey, {
    actor,
    entity: entityName,
    time: formatActivityTimeLabel(timestampMs, locale),
  });
}

export function buildTimelineEntries(
  events: HaLogbookEvent[],
  actorResolver: (event: HaLogbookEvent) => string,
  verbResolver: (event: HaLogbookEvent) => TranslationKey,
  maxEntries: number,
  textResolver: (
    event: HaLogbookEvent,
    timestampMs: number,
    actor: string,
    verbKey: TranslationKey,
  ) => string,
) {
  return events
    .map((event, index) => {
      const timestampMs = toTimestampMs(event.when);
      if (!timestampMs) {
        return null;
      }
      const entityId = toTrimmedString(event.entity_id);
      const actor = actorResolver(event);
      const verbKey = verbResolver(event);
      return {
        id: `${entityId ?? 'event'}-${timestampMs}-${index}`,
        entityId,
        timestampMs,
        actor,
        verbKey,
        text: textResolver(event, timestampMs, actor, verbKey),
      } satisfies ActivityTimelineEntry;
    })
    .filter((entry): entry is ActivityTimelineEntry => entry !== null)
    .sort((left, right) => right.timestampMs - left.timestampMs)
    .slice(0, maxEntries);
}
