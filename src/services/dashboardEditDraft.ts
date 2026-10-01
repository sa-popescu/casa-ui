import {
  parseDashboardLayout,
  type DashboardLayoutConfiguration,
} from './dashboardConfigurationRepository';
import { stripWidgetRuntimeState } from './dashboardPersistenceProjection';
import { safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';
import { stripWidgetSecretsFromWidgets } from './widgetSecrets';

const DRAFT_SCHEMA = 'casaui-dashboard-edit-draft';
// The schema drafts saved by releases before 1.0 carry; still read, so a draft
// in progress during the update is not lost. Written drafts use DRAFT_SCHEMA.
const LEGACY_DRAFT_SCHEMA = 'premium-home-dashboard-edit-draft';
const DRAFT_VERSION = 1;

type StoredDashboardEditDraft = {
  schema: typeof DRAFT_SCHEMA;
  version: typeof DRAFT_VERSION;
  createdAt: number;
  updatedAt: number;
  baseRevision: number | null;
  dashboard: DashboardLayoutConfiguration;
};

export type DashboardEditDraft = Omit<StoredDashboardEditDraft, 'schema' | 'version'>;

export const DASHBOARD_EDIT_DRAFT_STORAGE_KEY = 'casaui.dashboard-edit-draft.v1';

export function saveDashboardEditDraft(
  storage: Storage,
  input: Omit<DashboardEditDraft, 'updatedAt'>,
) {
  const dashboard: DashboardLayoutConfiguration = {
    ...input.dashboard,
    widgets: stripWidgetSecretsFromWidgets(
      input.dashboard.widgets.map((widget) => stripWidgetRuntimeState(widget)),
    ),
  };
  const payload: StoredDashboardEditDraft = {
    schema: DRAFT_SCHEMA,
    version: DRAFT_VERSION,
    ...input,
    updatedAt: Date.now(),
    dashboard,
  };
  safeSetItem(storage, DASHBOARD_EDIT_DRAFT_STORAGE_KEY, JSON.stringify(payload));
}

export function readDashboardEditDraft(storage: Storage): DashboardEditDraft | null {
  try {
    const raw = safeGetItem(storage, DASHBOARD_EDIT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Omit<StoredDashboardEditDraft, 'schema'>> & { schema?: unknown };
    if (
      (parsed.schema !== DRAFT_SCHEMA && parsed.schema !== LEGACY_DRAFT_SCHEMA) ||
      parsed.version !== DRAFT_VERSION ||
      typeof parsed.createdAt !== 'number' ||
      !Number.isFinite(parsed.createdAt) ||
      typeof parsed.updatedAt !== 'number' ||
      !Number.isFinite(parsed.updatedAt) ||
      (parsed.baseRevision !== null &&
        (typeof parsed.baseRevision !== 'number' || !Number.isSafeInteger(parsed.baseRevision)))
    ) {
      safeRemoveItem(storage, DASHBOARD_EDIT_DRAFT_STORAGE_KEY);
      return null;
    }
    const dashboard = parseDashboardLayout(parsed.dashboard);
    if (!dashboard) {
      safeRemoveItem(storage, DASHBOARD_EDIT_DRAFT_STORAGE_KEY);
      return null;
    }
    return {
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      baseRevision: parsed.baseRevision,
      dashboard,
    };
  } catch {
    return null;
  }
}

export function discardDashboardEditDraft(storage: Storage) {
  safeRemoveItem(storage, DASHBOARD_EDIT_DRAFT_STORAGE_KEY);
}
