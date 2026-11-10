// How the answers of the Home Assistant repository become the save results
// and the save status the dashboard shows.
import type {
  DashboardConfigurationLoadResult,
  DashboardConfigurationSaveResult,
  SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import type {
  DashboardLayoutSaveErrorCode,
  DashboardLayoutSaveResult,
  DashboardLayoutSaveStatus,
} from '../../services/dashboard/layoutSaveResult';

// Where a confirmed save went, for the save status: the Casa UI integration's
// shared_house document.
export const SHARED_HOUSE_STORAGE_LABEL = 'home_assistant:casaui/shared_house';

export function errorResult(code: DashboardLayoutSaveErrorCode): DashboardLayoutSaveResult {
  return { ok: false, attemptedAt: Date.now(), code };
}

export function errorCodeFromLoad(result: DashboardConfigurationLoadResult): DashboardLayoutSaveErrorCode {
  if (result.status === 'unauthorized') return 'server_unauthorized';
  if (result.status === 'unsupported') return 'server_unsupported';
  return 'server_unavailable';
}

export function errorCodeFromSave(result: Exclude<DashboardConfigurationSaveResult, { status: 'saved' }>): DashboardLayoutSaveErrorCode {
  if (result.status === 'conflict') return 'server_conflict';
  if (result.status === 'unauthorized') return 'server_unauthorized';
  if (result.status === 'unsupported') return 'server_unsupported';
  return 'server_unavailable';
}

export function savedResultFor(document: SharedHouseConfiguration): DashboardLayoutSaveResult {
  return {
    ok: true,
    savedAt: Date.parse(document.updatedAt) || Date.now(),
    storageKey: SHARED_HOUSE_STORAGE_LABEL,
    bytes: new Blob([JSON.stringify(document)]).size,
  };
}

export function statusFromResult(result: DashboardLayoutSaveResult): DashboardLayoutSaveStatus {
  return result.ok === true
    ? { phase: 'saved', savedAt: result.savedAt }
    : { phase: 'error', attemptedAt: result.attemptedAt, code: result.code };
}
