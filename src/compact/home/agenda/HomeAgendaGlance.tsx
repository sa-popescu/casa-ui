import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { GlanceButton } from '../showcase/HomeGlance';
import { AgendaSheet } from './AgendaSheet';
import { summarizeAgenda, type AgendaEvent } from './agendaModel';
import { useAgenda } from './useAgenda';
import './agenda.css';

/**
 * Today from the house's calendars and lists, as a glance card: the next
 * event of today (or the first one coming), and how many things are left on
 * the lists. A tap opens the week and the lists, where items are ticked,
 * added and removed. Nothing is drawn while Home Assistant has no calendar
 * and no list, so a house without them sees no card.
 */
export function HomeAgendaGlance({ connected, callApi }: { connected: boolean; callApi: DashboardHaApiCaller | null | undefined }) {
  const { t, formatDate } = useI18n();
  const agenda = useAgenda({ connected, callApi });
  const [open, setOpen] = useState(false);
  if (agenda.calendars.length === 0 && agenda.lists.length === 0) return null;

  const summary = summarizeAgenda(agenda.events, agenda.todo, new Date());
  const timeOf = (event: AgendaEvent) =>
    event.allDay ? t('agenda.allDay') : formatDate(event.start, { hour: '2-digit', minute: '2-digit' });
  const first = summary.today[0];
  let value: string;
  if (first) value = `${timeOf(first)} · ${first.summary}`;
  // Until the calendars answer, say so: "nothing today" would be a guess.
  else if (agenda.calendars.length > 0) value = agenda.events === null ? t('agenda.reading') : t('agenda.nothingToday');
  else value = t('agenda.openItems', { count: summary.open });

  const details: string[] = [];
  if (summary.today.length > 1) details.push(t('agenda.moreToday', { count: summary.today.length - 1 }));
  else if (!first && summary.next) {
    details.push(`${formatDate(summary.next.start, { weekday: 'short' })} · ${summary.next.summary}`);
  }
  if (agenda.calendars.length > 0 && agenda.lists.length > 0) details.push(t('agenda.openItems', { count: summary.open }));
  const detail = details.join(' · ');

  return (
    <>
      <GlanceButton
        icon={CalendarDays}
        title={t('agenda.title')}
        value={value}
        detail={detail || undefined}
        multiline
        label={t('agenda.open', { value: [value, detail].filter(Boolean).join(', ') })}
        onClick={() => setOpen(true)}
      />
      <AgendaSheet open={open} onClose={() => setOpen(false)} agenda={agenda} />
    </>
  );
}
