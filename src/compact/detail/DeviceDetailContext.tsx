import { createContext, useContext, type ReactNode } from 'react';
import type { HaApiCaller } from '../../services/haHistory';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { CompactDeviceCommands } from './CompactDeviceSheet';

/**
 * What a page needs to draw a device's controls in place, outside the detail
 * sheet: the registries (a device's other switches, settings and readings
 * come from them) and the commands, bound to whichever device is drawn. The
 * board provides it; null where a page is drawn on its own.
 */
export type DeviceDetailEnvironment = {
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  commandsFor: (widget: Widget) => CompactDeviceCommands;
  // Reads Home Assistant's recorder, for a reading's last day.
  callApi?: HaApiCaller;
};

const DeviceDetailContext = createContext<DeviceDetailEnvironment | null>(null);

export function DeviceDetailProvider({ value, children }: { value: DeviceDetailEnvironment; children: ReactNode }) {
  return <DeviceDetailContext.Provider value={value}>{children}</DeviceDetailContext.Provider>;
}

export function useDeviceDetailEnvironment() {
  return useContext(DeviceDetailContext);
}
