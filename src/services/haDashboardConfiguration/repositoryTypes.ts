// The types the Home Assistant dashboard configuration repository takes and
// answers with: the API caller, its options, and the results of its probe and
// of the authoritative reset.
import type { DashboardResetMarker } from '../dashboardReset';

export type DashboardHaApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown | null | undefined>;

export type HaDashboardConfigurationRepositoryOptions = {
  callApi: DashboardHaApiCaller;
  isConnected: () => boolean;
  canManageSharedConfiguration: () => boolean;
};

export type HaDashboardStorageCapability =
  | 'available_read_write'
  | 'available_read_only'
  | 'offline'
  | 'unsupported'
  | 'error';

export type HaDashboardAuthoritativeResetResult =
  | { status: 'reset'; marker: DashboardResetMarker }
  | { status: 'unauthorized' }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'error'; reason?: string };

export type HaDashboardResetMarkerLoadResult =
  | { status: 'found'; marker: DashboardResetMarker }
  | { status: 'empty' }
  | { status: 'unauthorized' }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'error'; reason?: string };
