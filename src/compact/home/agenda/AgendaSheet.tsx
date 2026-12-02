import { useMemo, useRef, useState } from 'react';
import { CalendarDays, MapPin, Plus, Repeat } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  AGENDA_DAYS,
  addDays,
  dayKey,
  groupEventsByDay,
  isRepeating,
  startOfDay,
  type AgendaDay,
  type AgendaEvent,
  type CalendarInfo,
} from './agendaModel';
import { calendarStyle } from './calendarStyle';
import { EventEditorSheet, type EventEditorTarget } from './EventEditorSheet';
import type { Agenda } from './useAgenda';
import './agenda.css';

function EventCard({ event, day, onOpen }: { event: AgendaEvent; day: AgendaDay; onOpen: () => void }) {
  const { t, formatDate } = useI18n();
  const time = { hour: '2-digit', minute: '2-digit' } as const;
  // An event that began before this day, or goes on after it, says so.
  const startsToday = event.start.getTime() >= day.date.getTime();
  const endsToday = event.end.getTime() <= addDays(day.date, 1).getTime();
  const start = event.allDay ? t('agenda.allDay') : startsToday ? formatDate(event.start, time) : t('agenda.continues');
  const end = event.allDay ? '' : endsToday ? formatDate(event.end, time) : '';
  const when = end ? `${start}–${end}` : start;
  return (
    <li>
      <button
        type="button"
        className="cx-cal-event"
        style={calendarStyle(event.color)}
        onClick={onOpen}
        aria-label={t('agenda.event.open', { event: event.summary, calendar: event.calendarName, when })}
      >
        <span className="cx-cal-event__time">
          <span className="cx-cal-event__start">{start}</span>
          {end ? <span className="cx-cal-event__end">{end}</span> : null}
        </span>
        <span className="cx-cal-event__body">
          <span className="cx-cal-event__title">
            {event.summary}
            {isRepeating(event) ? <Repeat className="cx-cal-event__repeat" size={13} aria-hidden="true" /> : null}
          </span>
          <span className="cx-cal-event__meta">
            <span className="cx-cal-event__calendar">{event.calendarName}</span>
            {event.location ? (
              <span className="cx-cal-event__place">
                <MapPin size={12} aria-hidden="true" />
                {event.location}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function dayTitle(date: Date, from: Date, t: ReturnType<typeof useI18n>['t'], formatDate: ReturnType<typeof useI18n>['formatDate']) {
  const label = formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  const long = label.charAt(0).toUpperCase() + label.slice(1);
  if (dayKey(date) === dayKey(from)) return `${t('agenda.today')} · ${label}`;
  if (dayKey(date) === dayKey(addDays(from, 1))) return `${t('agenda.tomorrow')} · ${label}`;
  return long;
}

function CalendarFilters({ calendars, hidden, onToggle }: { calendars: CalendarInfo[]; hidden: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const { t } = useI18n();
  if (calendars.length < 2) return null;
  return (
    <div className="cx-cal-filters" role="group" aria-label={t('agenda.event.calendars')}>
      {calendars.map((calendar) => {
        const shown = !hidden.has(calendar.entityId);
        return (
          <button
            key={calendar.entityId}
            type="button"
            className="cx-cal-filter"
            style={calendarStyle(calendar.color)}
            aria-pressed={shown}
            onClick={() => onToggle(calendar.entityId)}
          >
            <span className="cx-cal-filter__swatch" aria-hidden="true" />
            {calendar.name}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The house's calendars: a strip of the next two weeks with a dot per
 * calendar on each day, the calendars to show or hide in their colours, and
 * every event as a card in its calendar's colour. A tap on an event opens it;
 * "New event" adds one.
 */
export function AgendaSheet({ open, onClose, agenda }: { open: boolean; onClose: () => void; agenda: Agenda }) {
  const { t, formatDate } = useI18n();
  const [editing, setEditing] = useState<EventEditorTarget | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const visible = useMemo(
    () => agenda.events?.filter((event) => !agenda.hiddenCalendars.has(event.calendarId)) ?? null,
    [agenda.events, agenda.hiddenCalendars],
  );
  const days = visible ? groupEventsByDay(visible, agenda.from) : [];
  const canAdd = agenda.calendarInfo.some((calendar) => calendar.canCreate);
  const today = startOfDay(new Date());
  const strip = Array.from({ length: AGENDA_DAYS }, (_, offset) => addDays(agenda.from, offset));

  const goTo = (date: Date) => {
    const key = dayKey(date);
    setSelectedDay(key);
    const target = listRef.current?.querySelector<HTMLElement>(`[data-day="${key}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const newOn = (date: Date) => setEditing({ kind: 'new', day: date < today ? today : date });

  return (
    <DetailSheet open={open} onClose={onClose} title={t('agenda.calendarTitle')} icon={CalendarDays} tone="cool" closeLabel={t('compact.nav.close')}>
      <div className="cx-detail cx-cal">
        {canAdd ? (
          <button
            type="button"
            className="cx-primary-button cx-cal__add"
            onClick={() => newOn(selectedDay ? strip.find((date) => dayKey(date) === selectedDay) ?? today : today)}
          >
            <Plus size={18} aria-hidden="true" />
            {t('agenda.event.add')}
          </button>
        ) : null}

        <CalendarFilters calendars={agenda.calendarInfo} hidden={agenda.hiddenCalendars} onToggle={agenda.toggleCalendar} />

        <div className="cx-cal-strip" role="list" aria-label={t('agenda.week')}>
          {strip.map((date) => {
            const key = dayKey(date);
            const day = days.find((entry) => entry.key === key);
            const colors = [...new Set(day?.events.map((event) => event.color) ?? [])].slice(0, 4);
            const weekday = formatDate(date, { weekday: 'short' }).replace('.', '');
            return (
              <div role="listitem" key={key}>
                <button
                  type="button"
                  className="cx-cal-strip__day"
                  data-today={key === dayKey(today) || undefined}
                  aria-pressed={selectedDay === key}
                  aria-label={`${dayTitle(date, agenda.from, t, formatDate)}: ${t('agenda.eventsCount', { count: day?.events.length ?? 0 })}`}
                  onClick={() => goTo(date)}
                >
                  <span className="cx-cal-strip__weekday">{weekday}</span>
                  <span className="cx-cal-strip__date">{date.getDate()}</span>
                  <span className="cx-cal-strip__dots" aria-hidden="true">
                    {colors.map((color) => (
                      <span key={color} style={calendarStyle(color)} />
                    ))}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="cx-cal-list" ref={listRef}>
          {visible === null ? (
            <p className="cx-family-empty">{t('agenda.loading')}</p>
          ) : days.length === 0 ? (
            <p className="cx-family-empty">{t('agenda.nothingTwoWeeks')}</p>
          ) : (
            days.map((day) => (
              <section key={day.key} className="cx-cal-day" data-day={day.key} aria-label={dayTitle(day.date, agenda.from, t, formatDate)}>
                <h3 className="cx-cal-day__title" data-today={day.key === dayKey(today) || undefined}>
                  {dayTitle(day.date, agenda.from, t, formatDate)}
                </h3>
                <ul className="cx-cal-day__events">
                  {day.events.map((event, index) => (
                    <EventCard
                      key={`${event.calendarId}-${event.uid}-${event.start.getTime()}-${index}`}
                      event={event}
                      day={day}
                      onOpen={() => setEditing({ kind: 'edit', event })}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
      <EventEditorSheet target={open ? editing : null} agenda={agenda} onClose={() => setEditing(null)} />
    </DetailSheet>
  );
}
