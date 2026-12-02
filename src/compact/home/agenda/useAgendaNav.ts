import { useCallback, useState } from 'react';
import { CalendarDays, ListChecks } from 'lucide-react';
import type { CompactNavItem } from '../../shell/CompactNavigation';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { selectAgendaSources } from './agendaModel';

export type AgendaSheetKind = 'calendar' | 'lists';

const whatTheHouseHas = (states: HaEntityStateMap) => {
  const sources = selectAgendaSources(states);
  return `${sources.calendars.length > 0 ? 'c' : ''}${sources.lists.length > 0 ? 'l' : ''}`;
};

/**
 * Which of the two sheets is open, the calendar or the lists, and the
 * entries that open them from the navigation (More on a phone, the tools of
 * the sidebar): "Calendar" in a house with a calendar, "Lists" in a house
 * with a list or reminders.
 */
export function useAgendaNav() {
  const { t } = useI18n();
  const [openSheet, setOpenSheet] = useState<AgendaSheetKind | null>(null);
  const has = useEntityStates(whatTheHouseHas, Object.is, { raw: true });
  const openCalendar = useCallback(() => setOpenSheet('calendar'), []);
  const openLists = useCallback(() => setOpenSheet('lists'), []);
  const items: CompactNavItem[] = [];
  if (has.includes('c')) {
    items.push({ id: 'calendar', label: t('compact.nav.calendar'), icon: CalendarDays, pressed: openSheet === 'calendar', onSelect: openCalendar });
  }
  if (has.includes('l')) {
    items.push({ id: 'lists', label: t('compact.nav.lists'), icon: ListChecks, pressed: openSheet === 'lists', onSelect: openLists });
  }
  return { openSheet, setOpenSheet, items };
}
