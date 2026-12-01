import { useCallback, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { CompactNavItem } from '../../shell/CompactNavigation';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { selectAgendaSources } from './agendaModel';

const hasAgenda = (states: HaEntityStateMap) => {
  const sources = selectAgendaSources(states);
  return sources.calendars.length > 0 || sources.lists.length > 0;
};

/**
 * Whether the calendar sheet is open, and the "Calendar" entry that opens it
 * from the navigation (More on a phone, the tools of the sidebar). The entry
 * is null in a house with no calendar and no list.
 */
export function useAgendaNav() {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const available = useEntityStates(hasAgenda, Object.is, { raw: true });
  const open = useCallback(() => setIsOpen(true), []);
  const item: CompactNavItem | null = available
    ? { id: 'calendar', label: t('compact.nav.calendar'), icon: CalendarDays, pressed: isOpen, onSelect: open }
    : null;
  return { isOpen, setIsOpen, item };
}
