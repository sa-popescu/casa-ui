import type { CalendarEventInput } from '../../../services/calendarProtocol';
import { addDays, dayKey, type AgendaEvent } from './agendaModel';

/**
 * The event editor's fields, as the inputs hold them: a calendar, a title,
 * whole days or hours, a start and an end day ("YYYY-MM-DD") and time
 * ("HH:MM", where the screen is), a place and notes. A whole-day event ends
 * on the last day it covers here; Home Assistant counts the day after it.
 */
export type EventForm = {
  calendarId: string;
  summary: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  description: string;
};

export type EventFormProblem = 'summary' | 'start' | 'end';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})$/;
const MAX_SUMMARY = 255;

const pad = (value: number) => String(value).padStart(2, '0');
const timeOf = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function parseDate(value: string): Date | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dayKey(date) === value ? date : null;
}

function parseDateTime(day: string, time: string): Date | null {
  const date = parseDate(day);
  const match = TIME.exec(time);
  if (!date || !match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
}

/** A new event on `day`: the next whole hour when it is today, nine o'clock otherwise, for an hour. */
export function newEventForm(calendarId: string, day: Date, now = new Date()): EventForm {
  const today = dayKey(now) === dayKey(day);
  const start = today
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1)
    : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    calendarId,
    summary: '',
    allDay: false,
    startDate: dayKey(start),
    startTime: timeOf(start),
    endDate: dayKey(end),
    endTime: timeOf(end),
    location: '',
    description: '',
  };
}

export function eventFormFrom(event: AgendaEvent): EventForm {
  // A whole-day event ends on its last day here, not on the day after.
  const end = event.allDay ? addDays(event.end, -1) : event.end;
  const lastDay = event.allDay && end.getTime() < event.start.getTime() ? event.start : end;
  return {
    calendarId: event.calendarId,
    summary: event.summary,
    allDay: event.allDay,
    startDate: dayKey(event.start),
    startTime: event.allDay ? '09:00' : timeOf(event.start),
    endDate: dayKey(lastDay),
    endTime: event.allDay ? '10:00' : timeOf(event.end),
    location: event.location,
    description: event.description,
  };
}

/** What is wrong with the fields, first problem first; empty when they can be saved. */
export function eventFormProblems(form: EventForm): EventFormProblem[] {
  const problems: EventFormProblem[] = [];
  if (!form.summary.trim()) problems.push('summary');
  if (form.allDay) {
    const start = parseDate(form.startDate);
    const end = parseDate(form.endDate);
    if (!start) problems.push('start');
    else if (!end || end.getTime() < start.getTime()) problems.push('end');
    return problems;
  }
  const start = parseDateTime(form.startDate, form.startTime);
  const end = parseDateTime(form.endDate, form.endTime);
  if (!start) problems.push('start');
  else if (!end || end.getTime() <= start.getTime()) problems.push('end');
  return problems;
}

/** The fields as the integration takes them, or null while they cannot be saved. */
export function eventInputFrom(form: EventForm): CalendarEventInput | null {
  if (eventFormProblems(form).length > 0) return null;
  const summary = form.summary.replace(/\s+/g, ' ').trim().slice(0, MAX_SUMMARY);
  const extra = {
    ...(form.location.trim() ? { location: form.location.trim().slice(0, 255) } : {}),
    ...(form.description.trim() ? { description: form.description.slice(0, 4000) } : {}),
  };
  if (form.allDay) {
    const end = parseDate(form.endDate);
    if (!end) return null;
    return { summary, all_day: true, start: form.startDate, end: dayKey(addDays(end, 1)), ...extra };
  }
  const start = parseDateTime(form.startDate, form.startTime);
  const end = parseDateTime(form.endDate, form.endTime);
  if (!start || !end) return null;
  return { summary, all_day: false, start: start.toISOString(), end: end.toISOString(), ...extra };
}

/** Moving the start keeps the event as long as it was; an end before the start moves with it. */
export function withStart(form: EventForm, startDate: string, startTime: string): EventForm {
  const next = { ...form, startDate, startTime };
  if (form.allDay) {
    const oldStart = parseDate(form.startDate);
    const oldEnd = parseDate(form.endDate);
    const newStart = parseDate(startDate);
    if (!oldStart || !oldEnd || !newStart) return next;
    const days = Math.round((oldEnd.getTime() - oldStart.getTime()) / 86_400_000);
    return { ...next, endDate: dayKey(addDays(newStart, Math.max(0, days))) };
  }
  const oldStart = parseDateTime(form.startDate, form.startTime);
  const oldEnd = parseDateTime(form.endDate, form.endTime);
  const newStart = parseDateTime(startDate, startTime);
  if (!oldStart || !oldEnd || !newStart) return next;
  const length = Math.max(15 * 60 * 1000, oldEnd.getTime() - oldStart.getTime());
  const end = new Date(newStart.getTime() + length);
  return { ...next, endDate: dayKey(end), endTime: timeOf(end) };
}
