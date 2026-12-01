import { describe, expect, it } from 'vitest';
import type { AgendaEvent } from './agendaModel';
import { eventFormFrom, eventFormProblems, eventInputFrom, newEventForm, withStart } from './eventForm';

const base: AgendaEvent = {
  calendarId: 'calendar.familie',
  calendarName: 'Familie',
  summary: 'Dentist',
  location: 'Clinica',
  description: '',
  start: new Date(2026, 11, 8, 10, 0),
  end: new Date(2026, 11, 8, 10, 30),
  allDay: false,
  color: '#E63B7A',
  uid: 'abc',
  recurrenceId: '',
  rrule: '',
  rawStart: '2026-12-08T10:00:00+02:00',
};

describe('the event form', () => {
  it('starts a new event today at the next whole hour, for an hour', () => {
    const form = newEventForm('calendar.familie', new Date(2026, 11, 1), new Date(2026, 11, 1, 14, 20));
    expect([form.startDate, form.startTime, form.endDate, form.endTime]).toEqual(['2026-12-01', '15:00', '2026-12-01', '16:00']);
  });

  it('starts a new event on another day at nine', () => {
    const form = newEventForm('calendar.familie', new Date(2026, 11, 5), new Date(2026, 11, 1, 14, 20));
    expect([form.startDate, form.startTime, form.endTime]).toEqual(['2026-12-05', '09:00', '10:00']);
  });

  it('shows a whole-day event ending on its last day, and sends the day after it', () => {
    const form = eventFormFrom({ ...base, allDay: true, start: new Date(2026, 11, 2), end: new Date(2026, 11, 3) });
    expect([form.startDate, form.endDate]).toEqual(['2026-12-02', '2026-12-02']);
    expect(eventInputFrom(form)).toMatchObject({ all_day: true, start: '2026-12-02', end: '2026-12-03' });
  });

  it('sends a timed event as ISO times, with its place and without empty notes', () => {
    const input = eventInputFrom(eventFormFrom(base));
    expect(input).toEqual({
      summary: 'Dentist',
      all_day: false,
      start: new Date(2026, 11, 8, 10, 0).toISOString(),
      end: new Date(2026, 11, 8, 10, 30).toISOString(),
      location: 'Clinica',
    });
  });

  it('refuses no title and an end before the start', () => {
    const form = { ...eventFormFrom(base), summary: '  ', endTime: '09:00' };
    expect(eventFormProblems(form)).toEqual(['summary', 'end']);
    expect(eventInputFrom(form)).toBeNull();
  });

  it('keeps the length when the start moves', () => {
    const moved = withStart(eventFormFrom(base), '2026-12-09', '23:45');
    expect([moved.endDate, moved.endTime]).toEqual(['2026-12-10', '00:15']);
  });
});
