import { useState } from 'react';
import { CalendarDays, Plus, Repeat } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { addDays, dayKey, groupEventsByDay, isRepeating, type AgendaDay, type AgendaEvent } from './agendaModel';
import { CalendarDot, EventEditorSheet, type EventEditorTarget } from './EventEditorSheet';
import { TodoListSection } from './TodoListSection';
import type { Agenda } from './useAgenda';

function EventRow({ event, day, onOpen }: { event: AgendaEvent; day: AgendaDay; onOpen: () => void }) {
  const { t, formatDate } = useI18n();
  const time = { hour: '2-digit', minute: '2-digit' } as const;
  // An event that began before this day, or goes on after it, says so.
  const startsToday = event.start.getTime() >= day.date.getTime();
  const when = event.allDay
    ? t('agenda.allDay')
    : startsToday
      ? `${formatDate(event.start, time)}–${formatDate(event.end, time)}`
      : t('agenda.until', { time: formatDate(event.end, time) });
  const meta = [event.calendarName, event.location].filter(Boolean).join(' · ');
  return (
    <li className="cx-people-item">
      <button
        type="button"
        className="cx-people-row cx-agenda-event"
        style={event.color ? { borderInlineStartColor: event.color } : undefined}
        onClick={onOpen}
        aria-label={t('agenda.event.open', { event: event.summary, calendar: event.calendarName, when })}
      >
        <span className="cx-agenda-event__time">{when}</span>
        <span className="cx-people-row__label">
          <span className="cx-people-row__name cx-agenda-event__title">
            {event.summary}
            {isRepeating(event) ? <Repeat className="cx-agenda-event__repeat" size={12} aria-hidden="true" /> : null}
          </span>
          {meta ? (
            <span className="cx-people-row__since cx-agenda-event__meta">
              <CalendarDot color={event.color} />
              {meta}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

function dayTitle(day: AgendaDay, from: Date, t: ReturnType<typeof useI18n>['t'], formatDate: ReturnType<typeof useI18n>['formatDate']) {
  if (day.key === dayKey(from)) return t('agenda.today');
  if (day.key === dayKey(addDays(from, 1))) return t('agenda.tomorrow');
  const label = formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function EventsSection({ agenda, onEdit }: { agenda: Agenda; onEdit: (target: EventEditorTarget) => void }) {
  const { t, formatDate } = useI18n();
  const days = agenda.events ? groupEventsByDay(agenda.events, agenda.from) : [];
  const canAdd = agenda.calendarInfo.some((calendar) => calendar.canCreate);
  return (
    <section className="cx-detail-section" aria-label={t('agenda.week')}>
      <div className="cx-agenda-head">
        <h3 className="cx-detail-section__title">{t('agenda.week')}</h3>
        {canAdd ? (
          <button type="button" className="cx-secondary-button cx-agenda-head__add" onClick={() => onEdit({ kind: 'new', day: new Date() })}>
            <Plus size={16} aria-hidden="true" />
            {t('agenda.event.add')}
          </button>
        ) : null}
      </div>
      {agenda.calendarInfo.length > 1 ? (
        <ul className="cx-agenda-legend" aria-label={t('agenda.event.calendars')}>
          {agenda.calendarInfo.map((calendar) => (
            <li key={calendar.entityId}>
              <CalendarDot color={calendar.color} />
              {calendar.name}
            </li>
          ))}
        </ul>
      ) : null}
      {agenda.events === null ? (
        <p className="cx-family-empty">{t('agenda.loading')}</p>
      ) : days.length === 0 ? (
        <p className="cx-family-empty">{t('agenda.nothingThisWeek')}</p>
      ) : (
        days.map((day) => (
          <div key={day.key} className="cx-agenda-day">
            <h4 className="cx-agenda-day__title">{dayTitle(day, agenda.from, t, formatDate)}</h4>
            <ul className="cx-glance-rooms">
              {day.events.map((event, index) => (
                <EventRow
                  key={`${event.calendarId}-${event.start.getTime()}-${index}`}
                  event={event}
                  day={day}
                  onOpen={() => onEdit({ kind: 'edit', event })}
                />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/** The week of every calendar, and every list with what is left on it. */
export function AgendaSheet({ open, onClose, agenda }: { open: boolean; onClose: () => void; agenda: Agenda }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<EventEditorTarget | null>(null);
  return (
    <DetailSheet open={open} onClose={onClose} title={t('agenda.sheetTitle')} icon={CalendarDays} tone="cool" closeLabel={t('compact.nav.close')}>
      <div className="cx-detail cx-agenda">
        {agenda.calendars.length > 0 ? <EventsSection agenda={agenda} onEdit={setEditing} /> : null}
        {agenda.lists.map((source) => (
          <TodoListSection
            key={source.entityId}
            source={source}
            list={agenda.todo?.find((entry) => entry.entityId === source.entityId) ?? null}
            onAdd={(summary) => agenda.addItem(source.entityId, summary)}
            onSetStatus={(uid, status) => agenda.setItemStatus(source.entityId, uid, status)}
            onRemove={(uid) => agenda.removeItem(source.entityId, uid)}
          />
        ))}
      </div>
      <EventEditorSheet target={open ? editing : null} agenda={agenda} onClose={() => setEditing(null)} />
    </DetailSheet>
  );
}
