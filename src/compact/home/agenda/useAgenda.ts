import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEntityStates } from '../../../hooks/useHaEntities';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import { calendarErrorCode, type CalendarErrorCode, type CalendarEventInput, type CalendarScope } from '../../../services/calendarProtocol';
import {
  addTodoItem,
  createCalendarEvent,
  deleteCalendarEvent,
  fetchCalendars,
  fetchTodoLists,
  removeTodoItem,
  setTodoItemStatus,
  updateCalendarEvent,
  searchPlaces as searchPlacesWith,
  type Place,
} from './agendaClient';
import {
  AGENDA_DAYS,
  addDays,
  agendaFingerprint,
  selectAgendaSources,
  startOfDay,
  type AgendaEvent,
  type AgendaSource,
  type CalendarInfo,
  type TodoList,
  type TodoStatus,
} from './agendaModel';

const HIDDEN_CALENDARS_KEY = 'casaui.calendar.hidden';

function readHiddenCalendars(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_CALENDARS_KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : []);
  } catch {
    return new Set();
  }
}

// Calendars change elsewhere (a phone, iCloud) without their state moving.
const REFRESH_MS = 10 * 60 * 1000;

type Sources = { calendars: AgendaSource[]; lists: AgendaSource[] };

const sameSources = (left: Sources, right: Sources) =>
  JSON.stringify(left) === JSON.stringify(right);
const selectSources = (states: HaEntityStateMap) => selectAgendaSources(states);

export type CalendarChange =
  | { ok: true }
  | { ok: false; code: CalendarErrorCode | null }
  /** Moved to the other calendar, but still in the first one: it could not be deleted there. */
  | { ok: false; code: 'move_copied' };

export type Agenda = {
  calendars: AgendaSource[];
  /** Each calendar's colour and what can be done in it; read-only until read. */
  calendarInfo: CalendarInfo[];
  lists: AgendaSource[];
  /** Null until read, or when Home Assistant did not answer. */
  events: AgendaEvent[] | null;
  todo: TodoList[] | null;
  /** The day the events start on. */
  from: Date;
  addItem: (entityId: string, summary: string) => Promise<boolean>;
  setItemStatus: (entityId: string, uid: string, status: TodoStatus) => Promise<boolean>;
  removeItem: (entityId: string, uid: string) => Promise<boolean>;
  createEvent: (entityId: string, input: CalendarEventInput) => Promise<CalendarChange>;
  updateEvent: (event: AgendaEvent, scope: CalendarScope, input: CalendarEventInput) => Promise<CalendarChange>;
  deleteEvent: (event: AgendaEvent, scope: CalendarScope) => Promise<CalendarChange>;
  /** Real places for an event's location; null when the search did not answer. */
  searchPlaces: (query: string, language: string) => Promise<Place[] | null>;
  /** The calendars left out of the calendar and Home's card, on this device. */
  hiddenCalendars: ReadonlySet<string>;
  toggleCalendar: (entityId: string) => void;
  /** Into another calendar: added there, then deleted from its own. */
  moveEvent: (event: AgendaEvent, entityId: string, input: CalendarEventInput) => Promise<CalendarChange>;
};

/**
 * The calendars and lists of the house, read when the board connects, when
 * one of them changes in Home Assistant, every ten minutes and when the day
 * turns. A change to a list shows at once and is read back from Home
 * Assistant after; a refused one is undone by that read.
 */
export function useAgenda({ connected, callApi }: { connected: boolean; callApi: DashboardHaApiCaller | null | undefined }): Agenda {
  const sources = useEntityStates(selectSources, sameSources, { raw: true });
  const fingerprint = useEntityStates(agendaFingerprint, Object.is, { raw: true });
  const [events, setEvents] = useState<AgendaEvent[] | null>(null);
  const [calendarInfo, setCalendarInfo] = useState<CalendarInfo[]>([]);
  const [todo, setTodo] = useState<TodoList[] | null>(null);
  const [tick, setTick] = useState(0);
  const [today, setToday] = useState(() => startOfDay(new Date()).getTime());
  const generation = useRef(0);
  const [hiddenCalendars, setHiddenCalendars] = useState<ReadonlySet<string>>(readHiddenCalendars);
  const toggleCalendar = useCallback((entityId: string) => {
    setHiddenCalendars((current) => {
      const next = new Set(current);
      if (next.has(entityId)) next.delete(entityId);
      else next.add(entityId);
      try {
        window.localStorage.setItem(HIDDEN_CALENDARS_KEY, JSON.stringify([...next]));
      } catch {
        // A private window keeps the choice until the page closes.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setToday(startOfDay(new Date()).getTime());
      setTick((value) => value + 1);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (!connected || !callApi) return undefined;
    if (sources.calendars.length === 0 && sources.lists.length === 0) return undefined;
    const current = ++generation.current;
    let cancelled = false;
    const from = new Date(today);
    void Promise.all([
      fetchCalendars(callApi, sources.calendars, from, addDays(from, AGENDA_DAYS)).catch(() => null),
      fetchTodoLists(callApi, sources.lists).catch(() => null),
    ]).then(([nextEvents, nextTodo]) => {
      if (cancelled || current !== generation.current) return;
      if (nextEvents) {
        setEvents(nextEvents.events);
        setCalendarInfo(nextEvents.info);
      }
      if (nextTodo) setTodo(nextTodo);
    });
    return () => {
      cancelled = true;
    };
  }, [callApi, connected, fingerprint, sources, tick, today]);

  const change = useCallback(
    async (entityId: string, update: (list: TodoList) => TodoList, send: (api: DashboardHaApiCaller) => Promise<unknown>) => {
      if (!callApi) return false;
      setTodo((lists) => lists?.map((list) => (list.entityId === entityId ? update(list) : list)) ?? lists);
      try {
        await send(callApi);
        return true;
      } catch {
        return false;
      } finally {
        reload();
      }
    },
    [callApi, reload],
  );

  const addItem = useCallback(
    (entityId: string, summary: string) =>
      change(
        entityId,
        (list) => ({ ...list, items: [...list.items, { uid: `pending:${summary}`, summary, status: 'needs_action', due: '' }] }),
        (api) => addTodoItem(api, entityId, summary),
      ),
    [change],
  );
  const setItemStatus = useCallback(
    (entityId: string, uid: string, status: TodoStatus) =>
      change(
        entityId,
        (list) => ({ ...list, items: list.items.map((item) => (item.uid === uid ? { ...item, status } : item)) }),
        (api) => setTodoItemStatus(api, entityId, uid, status),
      ),
    [change],
  );
  const removeItem = useCallback(
    (entityId: string, uid: string) =>
      change(
        entityId,
        (list) => ({ ...list, items: list.items.filter((item) => item.uid !== uid) }),
        (api) => removeTodoItem(api, entityId, uid),
      ),
    [change],
  );

  const changeCalendar = useCallback(
    async (send: (api: DashboardHaApiCaller) => Promise<unknown>): Promise<CalendarChange> => {
      if (!callApi) return { ok: false, code: null };
      try {
        await send(callApi);
        return { ok: true };
      } catch (error) {
        return { ok: false, code: calendarErrorCode(error) };
      } finally {
        reload();
      }
    },
    [callApi, reload],
  );
  const createEvent = useCallback(
    (entityId: string, input: CalendarEventInput) => changeCalendar((api) => createCalendarEvent(api, entityId, input)),
    [changeCalendar],
  );
  const updateEvent = useCallback(
    (event: AgendaEvent, scope: CalendarScope, input: CalendarEventInput) =>
      changeCalendar((api) => updateCalendarEvent(api, event, scope, input)),
    [changeCalendar],
  );
  const deleteEvent = useCallback(
    async (event: AgendaEvent, scope: CalendarScope) => {
      const result = await changeCalendar((api) => deleteCalendarEvent(api, event, scope));
      if (result.ok) {
        // Gone at once; the read that follows brings back whatever the calendar still has.
        setEvents((list) =>
          list?.filter((entry) =>
            entry.calendarId !== event.calendarId ||
            entry.uid !== event.uid ||
            (scope === 'this' && entry.recurrenceId !== event.recurrenceId),
          ) ?? list,
        );
      }
      return result;
    },
    [changeCalendar],
  );
  const moveEvent = useCallback(
    async (event: AgendaEvent, entityId: string, input: CalendarEventInput): Promise<CalendarChange> => {
      const added = await changeCalendar((api) => createCalendarEvent(api, entityId, input));
      if (!added.ok) return added;
      const removed = await changeCalendar((api) => deleteCalendarEvent(api, event, 'this'));
      return removed.ok ? removed : { ok: false, code: 'move_copied' };
    },
    [changeCalendar],
  );

  const searchPlaces = useCallback(
    async (query: string, language: string) => (callApi ? searchPlacesWith(callApi, query, language) : null),
    [callApi],
  );

  const from = useMemo(() => new Date(today), [today]);
  return {
    calendars: sources.calendars,
    calendarInfo,
    lists: sources.lists,
    events,
    todo,
    from,
    addItem,
    setItemStatus,
    removeItem,
    createEvent,
    updateEvent,
    deleteEvent,
    moveEvent,
    hiddenCalendars,
    toggleCalendar,
    searchPlaces,
  };
}
