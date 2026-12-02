import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { AgendaSheet } from './AgendaSheet';
import { ListsSheet } from './ListsSheet';
import { useAgenda, type Agenda } from './useAgenda';
import type { AgendaSheetKind } from './useAgendaNav';

type AgendaContextValue = {
  agenda: Agenda;
  /** Opens the calendar, from wherever it is asked. */
  open: () => void;
  /** Opens the lists and reminders. */
  openLists: () => void;
};

const AgendaContext = createContext<AgendaContextValue | null>(null);

/**
 * The house's calendars and lists, read once for the whole board, and the two
 * sheets that show them: the calendar (Home's calendar card, "Calendar" in
 * More) and the lists and reminders (Home's lists card, "Lists" in More).
 * Which one is open is the board's to say.
 */
export function AgendaProvider({
  connected,
  callApi,
  openSheet,
  onOpenSheetChange,
  children,
}: {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  openSheet: AgendaSheetKind | null;
  onOpenSheetChange: (sheet: AgendaSheetKind | null) => void;
  children: ReactNode;
}) {
  const agenda = useAgenda({ connected, callApi });
  const value = useMemo(
    () => ({ agenda, open: () => onOpenSheetChange('calendar'), openLists: () => onOpenSheetChange('lists') }),
    [agenda, onOpenSheetChange],
  );
  return (
    <AgendaContext.Provider value={value}>
      {children}
      <AgendaSheet open={openSheet === 'calendar'} onClose={() => onOpenSheetChange(null)} agenda={agenda} />
      <ListsSheet open={openSheet === 'lists'} onClose={() => onOpenSheetChange(null)} agenda={agenda} />
    </AgendaContext.Provider>
  );
}

/** The board's agenda, or null outside an AgendaProvider. */
export function useAgendaContext() {
  return useContext(AgendaContext);
}
