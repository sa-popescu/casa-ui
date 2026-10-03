import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';

/**
 * Home Assistant's websocket commands for the parts of a page that are not
 * handed them as a prop (a cover inside a card, say). Null where a page is
 * drawn on its own, without the board around it.
 */
export type HaApi = { connected: boolean; callApi: DashboardHaApiCaller };

const HaApiContext = createContext<HaApi | null>(null);

export function HaApiProvider({ connected, callApi, children }: HaApi & { children: ReactNode }) {
  const value = useMemo(() => ({ connected, callApi }), [callApi, connected]);
  return <HaApiContext.Provider value={value}>{children}</HaApiContext.Provider>;
}

export function useHaApi() {
  return useContext(HaApiContext);
}
