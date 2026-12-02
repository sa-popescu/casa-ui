import { CalendarDays, ChevronRight, ListChecks } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { GlanceButton } from '../showcase/HomeGlance';
import { useAgendaContext } from './AgendaProvider';
import { calendarStyle } from './calendarStyle';
import { eventDay, summarizeAgenda, upcomingEvents, type AgendaEvent } from './agendaModel';
import './agenda.css';

/**
 * The house's calendar on Home, as a card of its own under the summary: the
 * next few events with their day, time and calendar, each in its calendar's
 * colour. A tap opens the calendar. Nothing is drawn while Home Assistant has
 * no calendar. The lists have a card of their own (HomeAgendaGlance).
 */
export function HomeAgendaCard() {
  const { t, formatDate } = useI18n();
  const context = useAgendaContext();
  if (!context || context.agenda.calendars.length === 0) return null;
  const { agenda, open } = context;

  const now = new Date();
  const shown = agenda.events?.filter((event) => !agenda.hiddenCalendars.has(event.calendarId)) ?? null;
  const upcoming = upcomingEvents(shown, now);
  const dayOf = (event: AgendaEvent) => {
    const day = eventDay(event, now);
    if (day === 'today') return t('agenda.today');
    if (day === 'tomorrow') return t('agenda.tomorrow');
    const label = formatDate(event.start, { weekday: 'short', day: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  const timeOf = (event: AgendaEvent) =>
    event.allDay ? t('agenda.allDay') : formatDate(event.start, { hour: '2-digit', minute: '2-digit' });

  const empty = agenda.events === null ? t('agenda.reading') : t('agenda.nothingThisWeek');
  const spoken = upcoming.length > 0
    ? upcoming.map((event) => `${dayOf(event)} ${timeOf(event)}, ${event.summary} (${event.calendarName})`).join('; ')
    : empty;

  return (
    <button
      type="button"
      className="cx-agenda-card"
      onClick={open}
      aria-label={t('agenda.openCard', { value: spoken })}
      data-testid="home-agenda-card"
    >
      <span className="cx-agenda-card__head">
        <span className="cx-agenda-card__icon" aria-hidden="true">
          <CalendarDays size={18} strokeWidth={2} />
        </span>
        <span className="cx-agenda-card__title">{t('agenda.cardTitle')}</span>
        <span className="cx-agenda-card__more">
          {t('agenda.seeAll')}
          <ChevronRight size={16} aria-hidden="true" />
        </span>
      </span>
      {upcoming.length > 0 ? (
        <span className="cx-agenda-card__list">
          {upcoming.map((event, index) => (
            <span
              key={`${event.calendarId}-${event.start.getTime()}-${index}`}
              className="cx-agenda-card__event"
              style={calendarStyle(event.color)}
            >
              <span className="cx-agenda-card__when" data-today={eventDay(event, now) === 'today' || undefined}>
                <span className="cx-agenda-card__day">{dayOf(event)}</span>
                <span className="cx-agenda-card__time">{timeOf(event)}</span>
              </span>
              <span className="cx-agenda-card__summary">
                {event.summary}
                <span className="cx-agenda-card__calendar">{event.calendarName}</span>
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span className="cx-agenda-card__empty">{empty}</span>
      )}
    </button>
  );
}

/**
 * The house's lists and reminders, as a glance card of their own: how many
 * things are left on them. A tap opens them, apart from the calendar.
 */
export function HomeAgendaGlance() {
  const { t } = useI18n();
  const context = useAgendaContext();
  if (!context || context.agenda.lists.length === 0) return null;
  const { agenda, openLists } = context;
  const value = t('agenda.openItems', { count: summarizeAgenda(null, agenda.todo, new Date()).open });
  return (
    <GlanceButton
      icon={ListChecks}
      title={t('agenda.listsTitle')}
      value={value}
      label={t('agenda.openLists', { value })}
      onClick={openLists}
    />
  );
}
