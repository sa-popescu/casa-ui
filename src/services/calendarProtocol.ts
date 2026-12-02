import { isRecord } from '../utils/values';

/**
 * The house's calendars in the app (custom_components/casaui/calendar_ws.py):
 * the events with their ids, each calendar's colour and what can be done in
 * it, and adding, changing and deleting an event. Anyone who may read a
 * calendar reads it; changing one needs the right to control it, which the
 * integration checks. The panel bridge passes them only in exactly these
 * shapes (validatePanelApiMessage here, isValidCalendarMessage in the parent
 * in docs/home-assistant-panel-bridge.md) and the integration checks them again.
 */

export const CALENDAR_EVENTS_TYPE = 'casaui/calendar/events';
export const CALENDAR_CREATE_TYPE = 'casaui/calendar/event/create';
export const CALENDAR_UPDATE_TYPE = 'casaui/calendar/event/update';
export const CALENDAR_DELETE_TYPE = 'casaui/calendar/event/delete';
/** Real places for an event's location (custom_components/casaui/places.py). */
export const PLACES_SEARCH_TYPE = 'casaui/places/search';

export const CALENDAR_MESSAGE_TYPES = [
  CALENDAR_EVENTS_TYPE,
  CALENDAR_CREATE_TYPE,
  CALENDAR_UPDATE_TYPE,
  CALENDAR_DELETE_TYPE,
  PLACES_SEARCH_TYPE,
] as const;

export type CalendarMessageType = (typeof CALENDAR_MESSAGE_TYPES)[number];

/** The refusals the integration names by a code in its message (calendar_ws.py, ERROR_CODES). */
export const CALENDAR_ERROR_CODES = [
  'not_found',
  'read_only',
  'invalid',
  'event_missing',
  'series_all_day',
  'cannot_connect',
  'unauthorized',
] as const;
export type CalendarErrorCode = (typeof CALENDAR_ERROR_CODES)[number];

export type CalendarScope = 'this' | 'series';

/** An event as the integration takes it: dates for a whole day (the end day not included), ISO times otherwise. */
export type CalendarEventInput = {
  summary: string;
  start: string;
  end: string;
  all_day: boolean;
  location?: string;
  description?: string;
};

// The same limits as the integration and the parent.
const ENTITY_ID = /^calendar\.[a-z0-9_]{1,200}$/;
const MAX_CALENDARS = 30;

function hasOnlyKeys(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

const isString = (value: unknown, min: number, max: number) =>
  typeof value === 'string' && value.length >= min && value.length <= max;
const isEntityId = (value: unknown) => typeof value === 'string' && ENTITY_ID.test(value);
const isWhen = (value: unknown) => isString(value, 10, 40);
const isScope = (value: unknown) => value === 'this' || value === 'series';

function isEventInput(value: unknown) {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['summary', 'start', 'end', 'all_day'], ['location', 'description']) &&
    typeof value.summary === 'string' &&
    value.summary.trim().length >= 1 &&
    value.summary.length <= 255 &&
    isWhen(value.start) &&
    isWhen(value.end) &&
    typeof value.all_day === 'boolean' &&
    (value.location === undefined || isString(value.location, 0, 255)) &&
    (value.description === undefined || isString(value.description, 0, 4000))
  );
}

function isEventRef(message: Record<string, unknown>) {
  return (
    isEntityId(message.entity_id) &&
    isString(message.uid, 1, 512) &&
    (message.recurrence_id === undefined || isString(message.recurrence_id, 1, 64)) &&
    isScope(message.scope) &&
    (message.original_start === undefined || isWhen(message.original_start))
  );
}

export function isCalendarMessageType(type: unknown): type is CalendarMessageType {
  return typeof type === 'string' && (CALENDAR_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each command, nothing more. */
export function isValidCalendarMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case CALENDAR_EVENTS_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'entity_ids', 'start', 'end']) &&
        Array.isArray(message.entity_ids) &&
        message.entity_ids.length >= 1 &&
        message.entity_ids.length <= MAX_CALENDARS &&
        message.entity_ids.every(isEntityId) &&
        isWhen(message.start) &&
        isWhen(message.end)
      );
    case CALENDAR_CREATE_TYPE:
      return hasOnlyKeys(message, ['type', 'entity_id', 'event']) && isEntityId(message.entity_id) && isEventInput(message.event);
    case CALENDAR_UPDATE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'entity_id', 'uid', 'scope', 'event'], ['recurrence_id', 'original_start']) &&
        isEventRef(message) &&
        isEventInput(message.event)
      );
    case PLACES_SEARCH_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'query'], ['language']) &&
        typeof message.query === 'string' &&
        message.query.trim().length >= 2 &&
        message.query.length <= 120 &&
        (message.language === undefined || (typeof message.language === 'string' && /^[a-z]{2}$/.test(message.language)))
      );
    case CALENDAR_DELETE_TYPE:
      return hasOnlyKeys(message, ['type', 'entity_id', 'uid', 'scope'], ['recurrence_id', 'original_start']) && isEventRef(message);
    default:
      return false;
  }
}

/** The code in a refusal's message, or null for any other error. */
export function calendarErrorCode(error: unknown): CalendarErrorCode | null {
  const message =
    error instanceof Error ? error.message : isRecord(error) && typeof error.message === 'string' ? error.message : '';
  const code = message.trim();
  return (CALENDAR_ERROR_CODES as readonly string[]).includes(code) ? (code as CalendarErrorCode) : null;
}
