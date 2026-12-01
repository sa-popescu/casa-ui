import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { AgendaSheet } from './AgendaSheet';
import { useAgenda, type Agenda } from './useAgenda';

type AgendaContextValue = {
  agenda: Agenda;
  /** Opens the week of every calendar and the lists, from wherever it is asked. */
  open: () => void;
};

const AgendaContext = createContext<AgendaContextValue | null>(null);

/**
 * The house's calendars and lists, read once for the whole board, and the
 * sheet that shows them. Home's calendar card and the "Calendar" entry of
 * More both open the same sheet; whether it is open is the board's to say.
 */
export function AgendaProvider({
  connected,
  callApi,
  isOpen,
  onOpenChange,
  children,
}: {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const agenda = useAgenda({ connected, callApi });
  const value = useMemo(() => ({ agenda, open: () => onOpenChange(true) }), [agenda, onOpenChange]);
  return (
    <AgendaContext.Provider value={value}>
      {children}
      <AgendaSheet open={isOpen} onClose={() => onOpenChange(false)} agenda={agenda} />
    </AgendaContext.Provider>
  );
}

/** The board's agenda, or null outside an AgendaProvider. */
export function useAgendaContext() {
  return useContext(AgendaContext);
}
