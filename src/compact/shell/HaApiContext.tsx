import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';

/** Home Assistant's services as get_services answers: by domain, by service, its description. */
export type HaServices = Record<string, Record<string, unknown>>;

/**
 * Home Assistant's websocket commands for the parts of a page that are not
 * handed them as a prop (a cover inside a card, say), and the services Home
 * Assistant offers, loaded once per connection by the board (null until
 * then). Null where a page is drawn on its own, without the board around it.
 */
export type HaApi = { connected: boolean; callApi: DashboardHaApiCaller; services?: HaServices | null };

const HaApiContext = createContext<HaApi | null>(null);

export function HaApiProvider({ connected, callApi, services = null, children }: HaApi & { children: ReactNode }) {
  const value = useMemo(() => ({ connected, callApi, services }), [callApi, connected, services]);
  return <HaApiContext.Provider value={value}>{children}</HaApiContext.Provider>;
}

export function useHaApi() {
  return useContext(HaApiContext);
}

/** The services Home Assistant offers, or null until it has listed them. */
export function useHaServices(): HaServices | null {
  return useContext(HaApiContext)?.services ?? null;
}
