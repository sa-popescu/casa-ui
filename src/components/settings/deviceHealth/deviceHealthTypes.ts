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
  | 'entities_orphaned'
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
  // Home Assistant restored the entity from its registry but no integration
  // provides it any more (the `restored` attribute): left behind by a rename
  // or a removed feature, it can only be removed.
  orphaned: boolean;
  configEntryId?: string;
};

/** An entity named in an issue, so the page can say which and act on it. */
export type DeviceHealthEntityRef = { id: string; name: string };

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
  // The device's own entities that are unavailable (the ones counted above),
  // and the entities no integration provides any more, by name.
  unavailableEntities: DeviceHealthEntityRef[];
  orphanedEntities: DeviceHealthEntityRef[];
  // The integration entry most of the device's entities come from, which
  // the page can reload.
  configEntryId?: string;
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
