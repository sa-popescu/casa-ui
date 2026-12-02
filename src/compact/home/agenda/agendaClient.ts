import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import {
  CALENDAR_CREATE_TYPE,
  CALENDAR_DELETE_TYPE,
  CALENDAR_EVENTS_TYPE,
  CALENDAR_UPDATE_TYPE,
  PLACES_SEARCH_TYPE,
  type CalendarEventInput,
  type CalendarScope,
} from '../../../services/calendarProtocol';
import {
  parseCalendarAnswer,
  parseCalendarEvents,
  readOnlyCalendarInfo,
  type CalendarInfo,
  parseTodoItems,
  type AgendaEvent,
  type AgendaSource,
  type TodoList,
  type TodoStatus,
} from './agendaModel';

/**
 * The calendar and list actions of Home Assistant, through the board's
 * websocket caller. Each is a plain `call_service`, which the panel bridge
 * already lets through: reading with return_response, writing one item.
 * Any calendar entity answers the same way (local, Google, CalDAV/iCloud).
 */

/**
 * The events with their ids and each calendar's colour and abilities, from
 * Casa UI's integration (casaui/calendar/events); from Home Assistant's own
 * action, read-only, when the integration does not answer it (an older one).
 */
export async function fetchCalendars(
  callApi: DashboardHaApiCaller,
  calendars: readonly AgendaSource[],
  start: Date,
  end: Date,
): Promise<{ events: AgendaEvent[]; info: CalendarInfo[] } | null> {
  if (calendars.length === 0) return { events: [], info: [] };
  try {
    const response = await callApi(
      {
        type: CALENDAR_EVENTS_TYPE,
        entity_ids: calendars.slice(0, 30).map((calendar) => calendar.entityId),
        start: start.toISOString(),
        end: end.toISOString(),
      },
      { throwOnError: true, reportError: false },
    );
    if (response != null) return parseCalendarAnswer(response, calendars);
  } catch {
    // An older integration: read the events without their ids below.
  }
  const events = await fetchCalendarEvents(callApi, calendars, start, end);
  if (!events) return null;
  const info = readOnlyCalendarInfo(calendars);
  return {
    events: events.map((event) => ({ ...event, color: info.find((entry) => entry.entityId === event.calendarId)?.color ?? '' })),
    info,
  };
}

export async function fetchCalendarEvents(
  callApi: DashboardHaApiCaller,
  calendars: readonly AgendaSource[],
  start: Date,
  end: Date,
): Promise<AgendaEvent[] | null> {
  if (calendars.length === 0) return [];
  const response = await callApi(
    {
      type: 'call_service',
      domain: 'calendar',
      service: 'get_events',
      service_data: { start_date_time: start.toISOString(), end_date_time: end.toISOString() },
      target: { entity_id: calendars.map((calendar) => calendar.entityId) },
      return_response: true,
    },
    { reportError: false },
  );
  return response == null ? null : parseCalendarEvents(response, calendars);
}

export async function fetchTodoLists(
  callApi: DashboardHaApiCaller,
  lists: readonly AgendaSource[],
): Promise<TodoList[] | null> {
  if (lists.length === 0) return [];
  const response = await callApi(
    {
      type: 'call_service',
      domain: 'todo',
      service: 'get_items',
      service_data: { status: ['needs_action', 'completed'] },
      target: { entity_id: lists.map((list) => list.entityId) },
      return_response: true,
    },
    { reportError: false },
  );
  return response == null ? null : parseTodoItems(response, lists);
}

function todoAction(callApi: DashboardHaApiCaller, entityId: string, service: string, serviceData: Record<string, unknown>) {
  return callApi(
    { type: 'call_service', domain: 'todo', service, service_data: serviceData, target: { entity_id: entityId } },
    { throwOnError: true },
  );
}

export function addTodoItem(callApi: DashboardHaApiCaller, entityId: string, summary: string) {
  return todoAction(callApi, entityId, 'add_item', { item: summary });
}

export function setTodoItemStatus(callApi: DashboardHaApiCaller, entityId: string, uid: string, status: TodoStatus) {
  return todoAction(callApi, entityId, 'update_item', { item: uid, status });
}

export function removeTodoItem(callApi: DashboardHaApiCaller, entityId: string, uid: string) {
  return todoAction(callApi, entityId, 'remove_item', { item: uid });
}

export function createCalendarEvent(callApi: DashboardHaApiCaller, entityId: string, event: CalendarEventInput) {
  return callApi({ type: CALENDAR_CREATE_TYPE, entity_id: entityId, event }, { throwOnError: true, reportError: false });
}

function eventRef(event: AgendaEvent, scope: CalendarScope) {
  return {
    entity_id: event.calendarId,
    uid: event.uid,
    scope,
    ...(event.recurrenceId ? { recurrence_id: event.recurrenceId } : {}),
    ...(event.rawStart.length >= 10 && event.rawStart.length <= 40 ? { original_start: event.rawStart } : {}),
  };
}

export function updateCalendarEvent(callApi: DashboardHaApiCaller, event: AgendaEvent, scope: CalendarScope, input: CalendarEventInput) {
  return callApi({ type: CALENDAR_UPDATE_TYPE, ...eventRef(event, scope), event: input }, { throwOnError: true, reportError: false });
}

export function deleteCalendarEvent(callApi: DashboardHaApiCaller, event: AgendaEvent, scope: CalendarScope) {
  return callApi({ type: CALENDAR_DELETE_TYPE, ...eventRef(event, scope) }, { throwOnError: true, reportError: false });
}

export type Place = { name: string; address: string; label: string };

/** Real places for the text typed in an event's location; null when the search did not answer. */
export async function searchPlaces(callApi: DashboardHaApiCaller, query: string, language: string): Promise<Place[] | null> {
  try {
    const response = await callApi(
      { type: PLACES_SEARCH_TYPE, query: query.trim().slice(0, 120), ...(/^[a-z]{2}$/.test(language) ? { language } : {}) },
      { throwOnError: true, reportError: false },
    );
    const record = response && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const answer = record.result && typeof record.result === 'object' ? (record.result as Record<string, unknown>) : record;
    const places = Array.isArray(answer.places) ? answer.places : [];
    return places.flatMap((place) => {
      if (!place || typeof place !== 'object') return [];
      const { name, address, label } = place as Record<string, unknown>;
      return typeof name === 'string' && typeof label === 'string'
        ? [{ name, address: typeof address === 'string' ? address : '', label }]
        : [];
    });
  } catch {
    return null;
  }
}
