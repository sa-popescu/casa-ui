// What saving the dashboard layout reports: the result of one save, the
// status the interface shows, and how a storage exception maps to an error code.

export type DashboardLayoutSaveErrorCode =
  | 'storage_unavailable'
  | 'server_unavailable'
  | 'server_unauthorized'
  | 'server_unsupported'
  | 'server_conflict'
  | 'migration_required'
  | 'quota_exceeded'
  | 'security_error'
  | 'serialization_error'
  | 'unknown';

export type DashboardLayoutSaveResult =
  | {
      ok: true;
      savedAt: number;
      storageKey: string;
      bytes: number;
    }
  | {
      ok: false;
      attemptedAt: number;
      code: DashboardLayoutSaveErrorCode;
    };

export type DashboardLayoutSaveStatus =
  | { phase: 'idle' }
  | { phase: 'dirty' }
  | { phase: 'saving' }
  | { phase: 'saved'; savedAt: number }
  | { phase: 'error'; attemptedAt: number; code: DashboardLayoutSaveErrorCode };

export function classifyDashboardStorageError(error: unknown): DashboardLayoutSaveErrorCode {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return 'quota_exceeded';
    }
    if (error.name === 'SecurityError') {
      return 'security_error';
    }
  }
  if (error instanceof TypeError) {
    return 'serialization_error';
  }
  return 'unknown';
}
