// The types the dashboard layout persistence hook takes and hands out.
import type {
  DashboardLayoutConfiguration,
  SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import type { DashboardResetMarker } from '../../services/dashboardReset';

export type UseHaDashboardLayoutPersistenceInput = {
  active: boolean;
  /** Loading remains active outside Edit Mode, while structural autosave does not. */
  autoSaveEnabled?: boolean;
  /** Keep a newer server revision pending while the local editor owns a draft. */
  deferRemoteUpdates?: boolean;
  isConnected: boolean;
  canManage: boolean;
  userId: string | null;
  callApi: DashboardHaApiCaller;
  dashboard: DashboardLayoutConfiguration;
  onHydrate: (dashboard: DashboardLayoutConfiguration) => void;
  onAuthoritativeReset?: (marker: DashboardResetMarker) => void;
  debounceMs?: number;
  remoteCheckIntervalMs?: number;
  /** Stable injection point for tests; production creates one id per mounted client. */
  clientId?: string;
};

export type DashboardRemoteUpdate = {
  revision: number;
  updatedAt: string;
  updatedByUserId: string;
};

/**
 * The house settings that are not the dashboard layout: the security page's
 * alarm and visible sensors/cameras, and the rooms page's hidden devices.
 */
export type SharedPresentationConfiguration = Pick<SharedHouseConfiguration, 'security' | 'rooms'>;
