import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import {
  parseCalendarEvents,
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
