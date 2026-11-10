// The Settings page's props, as the dashboard shell passes them, and the
// shapes its pages share. Kept apart from the page entry so the pages and
// hooks under ./settings can name these types without importing the entry.

import type React from 'react';
import type { HaArea } from '../../services/haAreas';
import type { HaConnectionStatus } from '../../hooks/useHaLiveConnection';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';
import type { ProfileHouseMember } from '../../components/settings/settingsHouseAccessModel';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type {
  DashboardRevisionHistoryStatus,
  DashboardRevisionRecord,
} from '../../services/dashboardRevisionHistory';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import type { DashboardAppearanceMode } from '../../theme/dashboardTheme';

export type SettingsDashboardProps = {
  developerMode: boolean;
  haStatus: HaConnectionStatus;
  haError: string | null;
  haStates: HaEntityStateMap;
  haAreas: HaArea[];
  haEntityRegistry?: HaEntityRegistryEntry[];
  haDeviceRegistry?: HaDeviceRegistryEntry[];
  sections: DashboardSection[];
  widgets: Widget[];
  houseMembers: ProfileHouseMember[];
  /** @deprecated Nothing reads it since the Dashboard page was removed. */
  currentLayoutId?: string;
  sensorHistoryByEntity?: Record<string, number[]>;
  onDeveloperModeChange: (value: boolean) => void;
  /**
   * @deprecated Exporting and restoring the Casa UI configuration live on the
   * Configuration page (SettingsDataBackupSection) alone now.
   */
  onDownloadBackup?: () => void;
  /** @deprecated See onDownloadBackup. */
  onRestoreBackup?: (file: File) => Promise<void>;
  // This device's theme. The row and its page appear only when both are given.
  appearanceMode?: DashboardAppearanceMode;
  onAppearanceModeChange?: (mode: DashboardAppearanceMode) => void;
  layoutRevisions?: DashboardRevisionRecord[];
  layoutRevisionHistoryStatus?: DashboardRevisionHistoryStatus;
  onRefreshLayoutRevisions?: () => Promise<boolean>;
  onRestoreLayoutRevision?: (revision: number) => Promise<DashboardLayoutSaveResult>;
  onCallService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  /**
   * Home Assistant WebSocket API caller, used by the area assistant for
   * `config/device_registry/update`. Absent in tests and when the connection
   * has not been established, which the assistant reports as offline rather
   * than pretending a write succeeded.
   */
  onCallHaApi?: (
    message: Record<string, unknown>,
    // throwOnError lets the Casa UI log tell an older integration from an outage.
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<unknown>;
  navigationRoute?: string;
  onNavigate?: (path: string) => void;
  managedSectionContent?: React.ReactNode;
  // The signed-in person, shown first on the hub; the profile lives in Settings.
  profile?: {
    name: string;
    detail?: string;
    avatarUrl?: string;
    onOpen: () => void;
  };
};

export type SettingsHaApiCaller = NonNullable<SettingsDashboardProps['onCallHaApi']>;
export type SettingsServiceCaller = SettingsDashboardProps['onCallService'];
export type SettingsProfile = NonNullable<SettingsDashboardProps['profile']>;

/**
 * The live Home Assistant data the Settings pages read, gathered once by the
 * page entry from its props so each page takes the part it needs.
 */
export type SettingsHouse = {
  status: HaConnectionStatus;
  error: string | null;
  connected: boolean;
  states: HaEntityStateMap;
  areas: HaArea[];
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  callApi?: SettingsHaApiCaller;
};

/** Opens another address of the dashboard (the page's onNavigate, when given). */
export type SettingsNavigate = (path: string) => void;
