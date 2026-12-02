import { isRecord } from '../../../utils/values';
import type { HaEntityStateMap } from '../../../types/ha';

/**
 * The house's calendars and lists, as Home Assistant keeps them: the events
 * of every `calendar.*` entity (from the `calendar.get_events` action) and
 * the items of every `todo.*` entity (from `todo.get_items`). Everything here
 * is pure: what Home Assistant answered goes in, what the screen shows comes
 * out, and a malformed answer gives nothing rather than an error.
 */

export const AGENDA_DAYS = 14;

export type AgendaSource = { entityId: string; name: string };

/** What can be done in a calendar, as the integration says (casaui/calendar/events). */
export type CalendarInfo = {
  entityId: string;
  name: string;
  /** Home Assistant's colour for the calendar, or one of ours by its place. */
  color: string;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  /** What "the whole series" changes: every occurrence, or this one and the ones after it. */
  series: 'all' | 'future';
};

export type AgendaEvent = {
  calendarId: string;
  calendarName: string;
  summary: string;
  location: string;
  description: string;
  start: Date;
  end: Date;
  allDay: boolean;
  /** The calendar's colour; "" when the events were read without it. */
  color: string;
  /** The event's id in its calendar; "" when the calendar gave none (it cannot be changed then). */
  uid: string;
  /** Which occurrence of an event that repeats; "" for one that does not. */
  recurrenceId: string;
  rrule: string;
  /** The start as the calendar wrote it, for finding the occurrence again. */
  rawStart: string;
};

/** One colour per calendar without its own, by its place among the calendars. */
export const CALENDAR_COLORS = ['#3B82F6', '#E63B7A', '#10B981', '#F59E0B', '#8B5CF6', '#06B6D4', '#EF4444', '#84CC16'] as const;

export function fallbackCalendarColor(index: number) {
  return CALENDAR_COLORS[((index % CALENDAR_COLORS.length) + CALENDAR_COLORS.length) % CALENDAR_COLORS.length] ?? '#3B82F6';
}

export function isRepeating(event: AgendaEvent) {
  return Boolean(event.recurrenceId || event.rrule);
}

export type AgendaDay = { key: string; date: Date; events: AgendaEvent[] };

export type TodoStatus = 'needs_action' | 'completed';

export type TodoItem = {
  /** Home Assistant's id for the item; the summary when the list gives none. */
  uid: string;
  summary: string;
  status: TodoStatus;
  /** "YYYY-MM-DD" or an ISO time, as the list stored it; "" when none. */
  due: string;
};

export type TodoList = AgendaSource & { items: TodoItem[] };

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const UNAVAILABLE = new Set(['unavailable', 'unknown']);
const MAX_ITEM_CHARS = 255;

function friendlyName(entityId: string, attributes: unknown) {
  const name = isRecord(attributes) && typeof attributes.friendly_name === 'string' ? attributes.friendly_name.trim() : '';
  return name || entityId.slice(entityId.indexOf('.') + 1).replace(/_/g, ' ');
}

/** The calendars and the lists of the house, by name, the unavailable ones left out. */
export function selectAgendaSources(states: HaEntityStateMap): { calendars: AgendaSource[]; lists: AgendaSource[] } {
  const calendars: AgendaSource[] = [];
  const lists: AgendaSource[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (!entity || UNAVAILABLE.has(String(entity.state))) continue;
    const source = { entityId, name: friendlyName(entityId, entity.rawAttributes) };
    if (entityId.startsWith('calendar.')) calendars.push(source);
    else if (entityId.startsWith('todo.')) lists.push(source);
  }
  const byName = (left: AgendaSource, right: AgendaSource) =>
    left.name.localeCompare(right.name) || left.entityId.localeCompare(right.entityId);
  return { calendars: calendars.sort(byName), lists: lists.sort(byName) };
}

/**
 * What changes when a calendar or a list changes, as one string: a new
 * value means the events or the items are read again. A list's state is the
 * number of its open items; a calendar's state and its next event move on
 * when an event starts or ends. Other changes arrive with the periodic read.
 */
export function agendaFingerprint(states: HaEntityStateMap) {
  return Object.keys(states)
    .filter((entityId) => entityId.startsWith('calendar.') || entityId.startsWith('todo.'))
    .sort()
    .map((entityId) => {
      const attributes = states[entityId]?.rawAttributes;
      const next = isRecord(attributes) ? `${String(attributes.message ?? '')}@${String(attributes.start_time ?? '')}` : '';
      return `${entityId}=${states[entityId]?.state}:${next}`;
    })
    .join('|');
}

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function dayKey(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A calendar time: a date alone is midnight of that day here, not in UTC. */
function parseCalendarTime(value: unknown): { date: Date; dateOnly: boolean } | null {
  if (typeof value !== 'string') return null;
  const dateOnly = DATE_ONLY.exec(value.trim());
  if (dateOnly) {
    return { date: new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])), dateOnly: true };
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? { date: new Date(parsed), dateOnly: false } : null;
}

/**
 * The per-entity answer of an action called with return_response, whichever
 * envelope the transport kept: `{ response: { [entity]: … } }`, the same under
 * `service_response` or `result`, or the map itself.
 */
export function responseByEntity(response: unknown): Record<string, unknown> {
  if (!isRecord(response)) return {};
  for (const key of ['response', 'service_response', 'result'] as const) {
    if (isRecord(response[key])) return responseByEntity(response[key]);
  }
  return response;
}

export function parseCalendarEvents(response: unknown, calendars: readonly AgendaSource[]): AgendaEvent[] {
  const byEntity = responseByEntity(response);
  const events: AgendaEvent[] = [];
  for (const calendar of calendars) {
    const entry = byEntity[calendar.entityId];
    const list = isRecord(entry) && Array.isArray(entry.events) ? entry.events : [];
    for (const raw of list) {
      if (!isRecord(raw)) continue;
      const start = parseCalendarTime(raw.start);
      const end = parseCalendarTime(raw.end) ?? start;
      const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
      if (!start || !end || !summary) continue;
      events.push(eventFrom(raw, calendar, '', summary, start, end));
    }
  }
  return sortEvents(events);
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function eventFrom(
  raw: Record<string, unknown>,
  calendar: AgendaSource,
  color: string,
  summary: string,
  start: { date: Date; dateOnly: boolean },
  end: { date: Date; dateOnly: boolean },
): AgendaEvent {
  return {
    calendarId: calendar.entityId,
    calendarName: calendar.name,
    summary,
    location: text(raw.location).trim(),
    description: text(raw.description),
    start: start.date,
    end: end.date,
    allDay: start.dateOnly,
    color,
    uid: text(raw.uid),
    recurrenceId: text(raw.recurrence_id),
    rrule: text(raw.rrule),
    rawStart: text(raw.start),
  };
}

function sortEvents(events: AgendaEvent[]) {
  return events.sort(
    (left, right) =>
      left.start.getTime() - right.start.getTime() ||
      Number(right.allDay) - Number(left.allDay) ||
      left.summary.localeCompare(right.summary),
  );
}

const COLOR = /^#[0-9a-fA-F]{3,8}$/;

/**
 * The integration's answer (casaui/calendar/events): every calendar with its
 * colour and what can be done in it, and the events with their ids. A
 * calendar the answer leaves out keeps its place colour and can only be read.
 */
export function parseCalendarAnswer(
  response: unknown,
  calendars: readonly AgendaSource[],
): { events: AgendaEvent[]; info: CalendarInfo[] } {
  const answer = isRecord(response) && isRecord(response.result) ? response.result : response;
  const rawCalendars = isRecord(answer) && Array.isArray(answer.calendars) ? answer.calendars : [];
  const rawEvents = isRecord(answer) && Array.isArray(answer.events) ? answer.events : [];
  const info = calendars.map((calendar, index): CalendarInfo => {
    const raw = rawCalendars.find((entry) => isRecord(entry) && entry.entity_id === calendar.entityId);
    const record = isRecord(raw) ? raw : {};
    return {
      entityId: calendar.entityId,
      name: calendar.name,
      color: typeof record.color === 'string' && COLOR.test(record.color) ? record.color : fallbackCalendarColor(index),
      canCreate: record.can_create === true,
      canUpdate: record.can_update === true,
      canDelete: record.can_delete === true,
      series: record.series === 'all' ? 'all' : 'future',
    };
  });
  const events: AgendaEvent[] = [];
  for (const raw of rawEvents) {
    if (!isRecord(raw)) continue;
    const index = calendars.findIndex((calendar) => calendar.entityId === raw.entity_id);
    const calendar = calendars[index];
    if (!calendar) continue;
    const start = parseCalendarTime(raw.start);
    const end = parseCalendarTime(raw.end) ?? start;
    const summary = text(raw.summary).trim();
    if (!start || !end || !summary) continue;
    events.push(eventFrom(raw, calendar, info[index]?.color ?? '', summary, start, end));
  }
  return { events: sortEvents(events), info };
}

/** Read-only calendars as the older answer gives them: their place colour, nothing to change. */
export function readOnlyCalendarInfo(calendars: readonly AgendaSource[]): CalendarInfo[] {
  return calendars.map((calendar, index) => ({
    entityId: calendar.entityId,
    name: calendar.name,
    color: fallbackCalendarColor(index),
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    series: 'future',
  }));
}

/**
 * The events by day, from `from` for `days` days: an event of several days
 * is listed on each of them (an all-day event's end is the day after it).
 * Days without events are left out.
 */
export function groupEventsByDay(events: readonly AgendaEvent[], from: Date, days = AGENDA_DAYS): AgendaDay[] {
  const result: AgendaDay[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    const dayStart = addDays(startOfDay(from), offset);
    const dayEnd = addDays(dayStart, 1);
    const onDay = events.filter((event) => {
      const endsAt = event.end.getTime() > event.start.getTime() ? event.end.getTime() : event.start.getTime() + 1;
      return event.start.getTime() < dayEnd.getTime() && endsAt > dayStart.getTime();
    });
    if (onDay.length > 0) result.push({ key: dayKey(dayStart), date: dayStart, events: onDay });
  }
  return result;
}

function isTodoStatus(value: unknown): value is TodoStatus {
  return value === 'needs_action' || value === 'completed';
}

export function parseTodoItems(response: unknown, lists: readonly AgendaSource[]): TodoList[] {
  const byEntity = responseByEntity(response);
  return lists.map((list) => {
    const entry = byEntity[list.entityId];
    const rawItems = isRecord(entry) && Array.isArray(entry.items) ? entry.items : [];
    const items: TodoItem[] = [];
    for (const raw of rawItems) {
      if (!isRecord(raw)) continue;
      const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
      if (!summary || !isTodoStatus(raw.status)) continue;
      const uid = typeof raw.uid === 'string' && raw.uid ? raw.uid : summary;
      items.push({ uid, summary, status: raw.status, due: typeof raw.due === 'string' ? raw.due : '' });
    }
    return { ...list, items };
  });
}

/** A new item as Home Assistant takes it: one line, trimmed, at most 255 characters; "" when empty. */
export function cleanTodoSummary(value: string) {
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_CHARS);
}

export function openItems(list: TodoList) {
  return list.items.filter((item) => item.status === 'needs_action');
}

export function doneItems(list: TodoList) {
  return list.items.filter((item) => item.status === 'completed');
}

/** True when the event has not ended yet at `now`. */
export function isUpcoming(event: AgendaEvent, now: Date) {
  const end = event.end.getTime() > event.start.getTime() ? event.end : event.start;
  return end.getTime() > now.getTime();
}

export type AgendaGlance = {
  /** Today's events that have not ended, all-day ones first. */
  today: AgendaEvent[];
  /** The first event after today, within the days read. */
  next: AgendaEvent | null;
  /** Open items over every list. */
  open: number;
};

export function summarizeAgenda(events: readonly AgendaEvent[] | null, todo: readonly TodoList[] | null, now: Date): AgendaGlance {
  const tomorrow = addDays(startOfDay(now), 1);
  const list = events ?? [];
  const today = list.filter((event) => event.start.getTime() < tomorrow.getTime() && isUpcoming(event, now));
  const next = list.find((event) => event.start.getTime() >= tomorrow.getTime()) ?? null;
  const open = (todo ?? []).reduce((count, entry) => count + openItems(entry).length, 0);
  return { today, next, open };
}

/** The first `limit` events that have not ended at `now`, in the order they start. */
export function upcomingEvents(events: readonly AgendaEvent[] | null, now: Date, limit = 3): AgendaEvent[] {
  return (events ?? []).filter((event) => isUpcoming(event, now)).slice(0, limit);
}

export type EventDay = 'today' | 'tomorrow' | 'later';

/** Whether an event falls today (or began before and goes on), tomorrow, or later. */
export function eventDay(event: AgendaEvent, now: Date): EventDay {
  const tomorrow = addDays(startOfDay(now), 1);
  if (event.start.getTime() < tomorrow.getTime()) return 'today';
  return event.start.getTime() < addDays(tomorrow, 1).getTime() ? 'tomorrow' : 'later';
}
