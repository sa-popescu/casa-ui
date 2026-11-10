import {
  classifyDashboardStorageError,
  type DashboardLayoutSaveErrorCode,
} from './dashboard/layoutSaveResult';
import {
  REAL_DASHBOARD_LAYOUT_STORAGE_KEY,
  REAL_DASHBOARD_RECOVERY_STORAGE_KEY,
} from './dashboardRuntime';

const RECOVERY_SCHEMA = 'ha-dashboard-layout-recovery';
const RECOVERY_VERSION = 1;

type StoredDashboardRecoverySnapshot = {
  schema: typeof RECOVERY_SCHEMA;
  version: typeof RECOVERY_VERSION;
  createdAt: number;
  layout: string;
};

export type DashboardRecoverySnapshot = {
  createdAt: number;
};

export type DashboardRecoveryResult =
  | { ok: true }
  | { ok: false; code: DashboardLayoutSaveErrorCode };

function isValidSerializedLayout(value: string) {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return (
      Boolean(parsed) &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.sections) &&
      Array.isArray(parsed.widgets)
    );
  } catch {
    return false;
  }
}

function parseRecoverySnapshot(value: string | null): StoredDashboardRecoverySnapshot | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as Partial<StoredDashboardRecoverySnapshot>;
    if (
      parsed.schema !== RECOVERY_SCHEMA ||
      parsed.version !== RECOVERY_VERSION ||
      typeof parsed.createdAt !== 'number' ||
      !Number.isFinite(parsed.createdAt) ||
      typeof parsed.layout !== 'string' ||
      !isValidSerializedLayout(parsed.layout)
    ) {
      return null;
    }
    return parsed as StoredDashboardRecoverySnapshot;
  } catch {
    return null;
  }
}

export function createDashboardRecoverySnapshot(storage: Storage): DashboardRecoveryResult {
  try {
    const layout = storage.getItem(REAL_DASHBOARD_LAYOUT_STORAGE_KEY);
    if (!layout || !isValidSerializedLayout(layout)) {
      return { ok: false, code: 'serialization_error' };
    }
    const snapshot: StoredDashboardRecoverySnapshot = {
      schema: RECOVERY_SCHEMA,
      version: RECOVERY_VERSION,
      createdAt: Date.now(),
      layout,
    };
    storage.setItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY, JSON.stringify(snapshot));
    return { ok: true };
  } catch (error) {
    return { ok: false, code: classifyDashboardStorageError(error) };
  }
}

export function readPendingDashboardRecoverySnapshot(
  storage: Storage,
): DashboardRecoverySnapshot | null {
  try {
    const recoveryKey = REAL_DASHBOARD_RECOVERY_STORAGE_KEY;
    const snapshot = parseRecoverySnapshot(storage.getItem(recoveryKey));
    if (!snapshot) {
      storage.removeItem(recoveryKey);
      return null;
    }

    const currentLayout = storage.getItem(REAL_DASHBOARD_LAYOUT_STORAGE_KEY);
    if (currentLayout === snapshot.layout) {
      storage.removeItem(recoveryKey);
      return null;
    }

    return { createdAt: snapshot.createdAt };
  } catch {
    return null;
  }
}

export function restoreDashboardRecoverySnapshot(storage: Storage): DashboardRecoveryResult {
  const recoveryKey = REAL_DASHBOARD_RECOVERY_STORAGE_KEY;
  try {
    const snapshot = parseRecoverySnapshot(storage.getItem(recoveryKey));
    if (!snapshot) {
      return { ok: false, code: 'serialization_error' };
    }
    storage.setItem(REAL_DASHBOARD_LAYOUT_STORAGE_KEY, snapshot.layout);
    storage.removeItem(recoveryKey);
    return { ok: true };
  } catch (error) {
    return { ok: false, code: classifyDashboardStorageError(error) };
  }
}

export function discardDashboardRecoverySnapshot(storage: Storage): DashboardRecoveryResult {
  try {
    storage.removeItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY);
    return { ok: true };
  } catch (error) {
    return { ok: false, code: classifyDashboardStorageError(error) };
  }
}
