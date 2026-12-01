import { describe, expect, it } from 'vitest';
import {
  agendaFingerprint,
  cleanTodoSummary,
  groupEventsByDay,
  parseCalendarEvents,
  parseTodoItems,
  selectAgendaSources,
  summarizeAgenda,
} from './agendaModel';

const family = { entityId: 'calendar.familie', name: 'Familie' };
const icloud = { entityId: 'calendar.icloud_home', name: 'Home (iCloud)' };
const shopping = { entityId: 'todo.cumparaturi', name: 'Cumpărături' };

describe('selectAgendaSources', () => {
  it('lists calendars and lists by name, without the unavailable ones or other domains', () => {
    const sources = selectAgendaSources({
      'calendar.b': { state: 'off', rawAttributes: { friendly_name: 'Zile libere' } },
      'calendar.a': { state: 'on', rawAttributes: { friendly_name: 'Familie' } },
      'calendar.gone': { state: 'unavailable' },
      'todo.shopping_list': { state: '3' },
      'light.lamp': { state: 'on' },
    });
    expect(sources.calendars.map((source) => source.name)).toEqual(['Familie', 'Zile libere']);
    expect(sources.lists).toEqual([{ entityId: 'todo.shopping_list', name: 'shopping list' }]);
  });

  it('changes its fingerprint when a list count or a calendar’s next event moves, not for other entities', () => {
    const base = { 'todo.a': { state: '2' }, 'calendar.a': { state: 'off', rawAttributes: { message: 'Dentist' } } };
    const before = agendaFingerprint(base);
    expect(agendaFingerprint({ ...base, 'light.lamp': { state: 'on' } })).toBe(before);
    expect(agendaFingerprint({ ...base, 'todo.a': { state: '1' } })).not.toBe(before);
    expect(agendaFingerprint({ ...base, 'calendar.a': { state: 'off', rawAttributes: { message: 'Școală' } } })).not.toBe(before);
  });
});

describe('parseCalendarEvents', () => {
  const response = {
    context: {},
    response: {
      'calendar.familie': {
        events: [
          { start: '2026-12-01T18:30:00+02:00', end: '2026-12-01T19:30:00+02:00', summary: 'Ședință', location: 'Școala 5' },
          { start: '2026-12-01', end: '2026-12-02', summary: 'Ziua Națională' },
          { start: 'nonsense', end: '2026-12-02', summary: 'Broken' },
          { start: '2026-12-01', end: '2026-12-02', summary: '' },
        ],
      },
      'calendar.icloud_home': { events: [{ start: '2026-12-03T09:00:00+02:00', end: '2026-12-03T10:00:00+02:00', summary: 'Dentist' }] },
    },
  };

  it('reads every calendar, drops malformed events and puts all-day events first on their day', () => {
    const events = parseCalendarEvents(response, [family, icloud]);
    expect(events.map((event) => [event.summary, event.allDay, event.calendarName])).toEqual([
      ['Ziua Națională', true, 'Familie'],
      ['Ședință', false, 'Familie'],
      ['Dentist', false, 'Home (iCloud)'],
    ]);
    expect(events[1]?.location).toBe('Școala 5');
  });

  it('reads an answer without the envelope, and gives nothing for an answer it does not know', () => {
    expect(parseCalendarEvents(response.response, [icloud])).toHaveLength(1);
    expect(parseCalendarEvents('oops', [family])).toEqual([]);
    expect(parseCalendarEvents({ service_response: { 'calendar.familie': { events: 'no' } } }, [family])).toEqual([]);
  });

  it('takes a date without a time as midnight here', () => {
    const [allDay] = parseCalendarEvents(response, [family]);
    expect(allDay?.start.getHours()).toBe(0);
    expect(allDay?.start.getDate()).toBe(1);
  });
});

describe('groupEventsByDay', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
  const event = (summary: string, start: Date, end: Date, allDay = false) => ({
    calendarId: 'calendar.familie',
    calendarName: 'Familie',
    summary,
    location: '',
    description: '',
    start,
    end,
    allDay,
    color: '',
    uid: '',
    recurrenceId: '',
    rrule: '',
    rawStart: '',
  });

  it('lists an event on every day it covers and leaves empty days out', () => {
    const trip = event('Munte', new Date(2026, 11, 1), new Date(2026, 11, 3), true);
    const dentist = event('Dentist', at(5, 9), at(5, 10));
    const days = groupEventsByDay([trip, dentist], at(1, 8));
    expect(days.map((day) => [day.key, day.events.map((entry) => entry.summary)])).toEqual([
      ['2026-12-01', ['Munte']],
      ['2026-12-02', ['Munte']],
      ['2026-12-05', ['Dentist']],
    ]);
  });

  it('keeps an event of no length on its day', () => {
    const reminder = event('Gunoi', at(2, 7), at(2, 7));
    expect(groupEventsByDay([reminder], at(1, 8)).map((day) => day.key)).toEqual(['2026-12-02']);
  });

  it('summarizes today without the events already over, the next day’s first, and the open items', () => {
    const done = event('Cafea', at(1, 7), at(1, 8));
    const later = event('Ședință', at(1, 18), at(1, 19));
    const tomorrow = event('Dentist', at(2, 9), at(2, 10));
    const summary = summarizeAgenda([done, later, tomorrow], [
      { ...shopping, items: [
        { uid: '1', summary: 'Lapte', status: 'needs_action', due: '' },
        { uid: '2', summary: 'Pâine', status: 'completed', due: '' },
      ] },
    ], at(1, 12));
    expect(summary.today.map((entry) => entry.summary)).toEqual(['Ședință']);
    expect(summary.next?.summary).toBe('Dentist');
    expect(summary.open).toBe(1);
  });
});

describe('parseTodoItems', () => {
  it('reads each list’s items, falling back to the summary as the id, and drops unknown statuses', () => {
    const lists = parseTodoItems(
      {
        response: {
          'todo.cumparaturi': {
            items: [
              { uid: 'a1', summary: 'Lapte', status: 'needs_action' },
              { summary: 'Ouă', status: 'completed', due: '2026-12-02' },
              { uid: 'x', summary: 'Ciudat', status: 'later' },
            ],
          },
        },
      },
      [shopping, { entityId: 'todo.missing', name: 'Missing' }],
    );
    expect(lists[0]?.items).toEqual([
      { uid: 'a1', summary: 'Lapte', status: 'needs_action', due: '' },
      { uid: 'Ouă', summary: 'Ouă', status: 'completed', due: '2026-12-02' },
    ]);
    expect(lists[1]?.items).toEqual([]);
  });

  it('cleans a new item to one trimmed line of at most 255 characters', () => {
    expect(cleanTodoSummary('  lapte \n  bio ')).toBe('lapte bio');
    expect(cleanTodoSummary('   ')).toBe('');
    expect(cleanTodoSummary('x'.repeat(300))).toHaveLength(255);
  });
});
