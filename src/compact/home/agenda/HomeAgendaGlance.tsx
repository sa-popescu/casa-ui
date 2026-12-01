import { CalendarDays, ChevronRight, ListChecks } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { GlanceButton } from '../showcase/HomeGlance';
import { useAgendaContext } from './AgendaProvider';
import { CalendarDot } from './EventEditorSheet';
import { eventDay, summarizeAgenda, upcomingEvents, type AgendaEvent } from './agendaModel';
import './agenda.css';

/**
 * The house's calendar on Home, as a card of its own under the summary: the
 * next few events of the week with their day and time, and what is left on
 * the lists. A tap opens the week and the lists. Nothing is drawn while
 * Home Assistant has no calendar.
 */
export function HomeAgendaCard() {
  const { t, formatDate } = useI18n();
  const context = useAgendaContext();
  if (!context || context.agenda.calendars.length === 0) return null;
  const { agenda, open } = context;

  const now = new Date();
  const upcoming = upcomingEvents(agenda.events, now);
  const summary = summarizeAgenda(agenda.events, agenda.todo, now);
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
            <span key={`${event.calendarId}-${event.start.getTime()}-${index}`} className="cx-agenda-card__event">
              <span className="cx-agenda-card__when" data-today={eventDay(event, now) === 'today' || undefined}>
                <span className="cx-agenda-card__day">{dayOf(event)}</span>
                <span className="cx-agenda-card__time">{timeOf(event)}</span>
              </span>
              <span className="cx-agenda-card__summary">
                <CalendarDot color={event.color} />
                {event.summary}
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span className="cx-agenda-card__empty">{empty}</span>
      )}
      {agenda.lists.length > 0 ? (
        <span className="cx-agenda-card__lists">
          <ListChecks size={16} aria-hidden="true" />
          {t('agenda.openItems', { count: summary.open })}
        </span>
      ) : null}
    </button>
  );
}

/**
 * The lists of a house without a calendar, as a glance card: how many things
 * are left on them. A tap opens the lists. A house with a calendar has the
 * calendar card instead, which counts the lists too.
 */
export function HomeAgendaGlance() {
  const { t } = useI18n();
  const context = useAgendaContext();
  if (!context || context.agenda.calendars.length > 0 || context.agenda.lists.length === 0) return null;
  const { agenda, open } = context;
  const value = t('agenda.openItems', { count: summarizeAgenda(null, agenda.todo, new Date()).open });
  return (
    <GlanceButton
      icon={ListChecks}
      title={t('agenda.listsTitle')}
      value={value}
      label={t('agenda.openLists', { value })}
      onClick={open}
    />
  );
}
