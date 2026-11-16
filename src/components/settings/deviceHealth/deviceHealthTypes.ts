// The shapes of the device health model: a device's status, its issues, its
// entities, the snapshot built for each device and the options to build it.

import type { HaArea } from '../../../services/haAreas';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Widget } from '../../../types/dashboardModels';
import type { AppLocale } from '../../../i18n/I18nProvider';

export type DeviceHealthStatus = 'operational' | 'warning' | 'offline' | 'unknown';

export type DeviceHealthIssueCode =
  | 'battery_low'
  | 'connectivity_off'
  | 'entities_unavailable'
  | 'entity_unavailable'
  | 'update_available'
  | 'connection_unavailable';

export type DeviceHealthIssue = {
  code: DeviceHealthIssueCode;
  label: string;
  detail: string;
};

export type DeviceHealthEntity = {
  id: string;
  domain: string;
  name: string;
  value: string;
  unavailable: boolean;
  diagnostic: boolean;
  config: boolean;
};

export type DeviceHealthSnapshot = {
  id: string;
  name: string;
  manufacturer?: string;
  model?: string;
  swVersion?: string;
  areaId?: string;
  areaName?: string;
  status: DeviceHealthStatus;
  statusLabel: string;
  issues: DeviceHealthIssue[];
  entities: DeviceHealthEntity[];
  entityCount: number;
  // Counts the device's own entities only: diagnostic, configuration and
  // update entities are left out, as in the device's status.
  unavailableEntityCount: number;
  batteryLevel?: number;
  batteryEntityId?: string;
  connectionState?: 'online' | 'offline';
  connectionEntityId?: string;
  signalStrength?: number;
  signalUnit?: string;
  signalEntityId?: string;
  updateAvailable: boolean;
  updateEntityIds: string[];
  dashboardWidgetCount: number;
  lastDataUpdate?: number;
  configurationUrl?: string;
};

export type BuildDeviceHealthOptions = {
  locale: AppLocale;
  connected: boolean;
  states: HaEntityStateMap;
  entityRegistry?: HaEntityRegistryEntry[];
  deviceRegistry?: HaDeviceRegistryEntry[];
  areas?: HaArea[];
  widgets?: Widget[];
  batteryWarningThreshold?: number;
};
