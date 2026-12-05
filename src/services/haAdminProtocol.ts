import { isRecord } from '../utils/values';
import { HA_ADDON_MESSAGE_TYPES, isValidHaAddonMessage } from './haAddonsProtocol';
import { HA_SETUP_MESSAGE_TYPES, isValidHaSetupMessage } from './haSetupProtocol';
import { HA_SYSTEM_MESSAGE_TYPES, isValidHaSystemMessage } from './haSystemProtocol';
import {
  HA_ADMIN_SUPERVISOR_ASK_TYPE,
  HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE,
  HA_ADMIN_SUPERVISOR_CLEAR_TYPE,
  HA_ADMIN_SUPERVISOR_RUN_TYPE,
  HA_ADMIN_SUPERVISOR_SET_TYPE,
  HA_ADMIN_SUPERVISOR_TYPE,
  HA_ADMIN_SUPERVISOR_UNDO_TYPE,
  isValidSupervisorAskMessage,
  isValidSupervisorSetMessage,
  isValidSupervisorUndoMessage,
} from './supervisorProtocol';

/**
 * Home Assistant's own settings, read and changed from Casa UI's Settings:
 * the integrations, the repairs, the bell, the log and the backups
 * (custom_components/casaui/ha_admin.py). Every command answers an
 * administrator only. The panel bridge passes them only in exactly these
 * shapes (validatePanelApiMessage here, isValidWsMessage in the parent in
 * docs/home-assistant-panel-bridge.md) and the integration checks them again.
 */

export const HA_ADMIN_SUMMARY_TYPE = 'casaui/ha/summary';
export const HA_ADMIN_INTEGRATIONS_TYPE = 'casaui/ha/integrations';
export const HA_ADMIN_INTEGRATION_ACTION_TYPE = 'casaui/ha/integration_action';
export const HA_ADMIN_REPAIRS_TYPE = 'casaui/ha/repairs';
export const HA_ADMIN_REPAIR_IGNORE_TYPE = 'casaui/ha/repair_ignore';
export const HA_ADMIN_NOTIFICATIONS_TYPE = 'casaui/ha/notifications';
export const HA_ADMIN_NOTIFICATION_DISMISS_TYPE = 'casaui/ha/notification_dismiss';
export const HA_ADMIN_LOG_TYPE = 'casaui/ha/log';
export const HA_ADMIN_LOG_CLEAR_TYPE = 'casaui/ha/log_clear';
export const HA_ADMIN_BACKUPS_TYPE = 'casaui/ha/backups';
export const HA_ADMIN_BACKUP_CREATE_TYPE = 'casaui/ha/backup_create';
export const HA_ADMIN_BACKUP_DELETE_TYPE = 'casaui/ha/backup_delete';
export const HA_ADMIN_BACKUP_DOWNLOAD_TYPE = 'casaui/ha/backup_download';
// Moving an automation from a package or another YAML file into
// automations.yaml, where Home Assistant lets it be edited
// (custom_components/casaui/automation_move.py).
export const HA_ADMIN_AUTOMATION_SOURCE_TYPE = 'casaui/ha/automation_source';
export const HA_ADMIN_AUTOMATION_MOVE_TYPE = 'casaui/ha/automation_move';

export const HA_ADMIN_MESSAGE_TYPES = [
  HA_ADMIN_SUMMARY_TYPE,
  HA_ADMIN_INTEGRATIONS_TYPE,
  HA_ADMIN_INTEGRATION_ACTION_TYPE,
  HA_ADMIN_REPAIRS_TYPE,
  HA_ADMIN_REPAIR_IGNORE_TYPE,
  HA_ADMIN_NOTIFICATIONS_TYPE,
  HA_ADMIN_NOTIFICATION_DISMISS_TYPE,
  HA_ADMIN_LOG_TYPE,
  HA_ADMIN_LOG_CLEAR_TYPE,
  HA_ADMIN_BACKUPS_TYPE,
  HA_ADMIN_BACKUP_CREATE_TYPE,
  HA_ADMIN_BACKUP_DELETE_TYPE,
  HA_ADMIN_BACKUP_DOWNLOAD_TYPE,
  HA_ADMIN_AUTOMATION_SOURCE_TYPE,
  HA_ADMIN_AUTOMATION_MOVE_TYPE,
  HA_ADMIN_SUPERVISOR_TYPE,
  HA_ADMIN_SUPERVISOR_SET_TYPE,
  HA_ADMIN_SUPERVISOR_RUN_TYPE,
  HA_ADMIN_SUPERVISOR_CLEAR_TYPE,
  HA_ADMIN_SUPERVISOR_UNDO_TYPE,
  HA_ADMIN_SUPERVISOR_ASK_TYPE,
  HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE,
  ...HA_ADDON_MESSAGE_TYPES,
  ...HA_SETUP_MESSAGE_TYPES,
  ...HA_SYSTEM_MESSAGE_TYPES,
] as const;

export type HaAdminMessageType = (typeof HA_ADMIN_MESSAGE_TYPES)[number];

export const HA_ADMIN_INTEGRATION_ACTIONS = ['reload', 'enable', 'disable', 'delete'] as const;
export type HaAdminIntegrationAction = (typeof HA_ADMIN_INTEGRATION_ACTIONS)[number];

// The same patterns as the integration (ha_admin.py) and the parent.
const ENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HA_NAME = /^[a-z0-9_]{1,64}$/;
const ISSUE_ID = /^[A-Za-z0-9_.:-]{1,255}$/;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const BACKUP_ID = /^[A-Za-z0-9_.-]{1,128}$/;
const AUTOMATION_ENTITY_ID = /^automation\.[a-z0-9_]{1,250}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const READ_ONLY_TYPES: ReadonlySet<string> = new Set([
  HA_ADMIN_SUMMARY_TYPE,
  HA_ADMIN_INTEGRATIONS_TYPE,
  HA_ADMIN_NOTIFICATIONS_TYPE,
  HA_ADMIN_LOG_TYPE,
  HA_ADMIN_LOG_CLEAR_TYPE,
  HA_ADMIN_BACKUPS_TYPE,
  HA_ADMIN_BACKUP_CREATE_TYPE,
  HA_ADMIN_SUPERVISOR_TYPE,
  HA_ADMIN_SUPERVISOR_RUN_TYPE,
  HA_ADMIN_SUPERVISOR_CLEAR_TYPE,
  HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE,
]);

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key)) && keys.every((key) => key in message);
}

export function isHaAdminMessageType(type: unknown): type is HaAdminMessageType {
  return typeof type === 'string' && (HA_ADMIN_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each command, nothing more. */
export function isValidHaAdminMessage(message: Record<string, unknown>): boolean {
  const { type } = message;
  if (typeof type !== 'string') return false;
  if (READ_ONLY_TYPES.has(type)) return hasOnlyKeys(message, ['type']);
  switch (type) {
    case HA_ADMIN_INTEGRATION_ACTION_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'entry_id', 'action']) &&
        typeof message.entry_id === 'string' &&
        ENTRY_ID.test(message.entry_id) &&
        (HA_ADMIN_INTEGRATION_ACTIONS as readonly unknown[]).includes(message.action)
      );
    case HA_ADMIN_REPAIRS_TYPE:
      return hasOnlyKeys(message, ['type', 'language']) && typeof message.language === 'string' && LANGUAGE.test(message.language);
    case HA_ADMIN_REPAIR_IGNORE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'domain', 'issue_id', 'ignore']) &&
        typeof message.domain === 'string' &&
        HA_NAME.test(message.domain) &&
        typeof message.issue_id === 'string' &&
        ISSUE_ID.test(message.issue_id) &&
        typeof message.ignore === 'boolean'
      );
    case HA_ADMIN_NOTIFICATION_DISMISS_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'notification_id']) &&
        typeof message.notification_id === 'string' &&
        message.notification_id.length >= 1 &&
        message.notification_id.length <= 255 &&
        !CONTROL_CHARACTERS.test(message.notification_id)
      );
    case HA_ADMIN_BACKUP_DELETE_TYPE:
    case HA_ADMIN_BACKUP_DOWNLOAD_TYPE:
      return hasOnlyKeys(message, ['type', 'backup_id']) && typeof message.backup_id === 'string' && BACKUP_ID.test(message.backup_id);
    case HA_ADMIN_AUTOMATION_SOURCE_TYPE:
    case HA_ADMIN_AUTOMATION_MOVE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'entity_id']) &&
        typeof message.entity_id === 'string' &&
        AUTOMATION_ENTITY_ID.test(message.entity_id)
      );
    case HA_ADMIN_SUPERVISOR_SET_TYPE:
      return isValidSupervisorSetMessage(message);
    case HA_ADMIN_SUPERVISOR_UNDO_TYPE:
      return isValidSupervisorUndoMessage(message);
    case HA_ADMIN_SUPERVISOR_ASK_TYPE:
      return isValidSupervisorAskMessage(message);
    default:
      return isValidHaAddonMessage(message) || isValidHaSetupMessage(message) || isValidHaSystemMessage(message);
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export type HaAdminSummary = {
  integrations: number;
  integrationsFailed: number;
  integrationsDisabled: number;
  repairs: number;
  notifications: number;
  logErrors: number | null;
  logWarnings: number | null;
  backups: number | null;
  newestBackup: string | null;
  addonsAvailable: boolean;
  /** Where this Home Assistant lists its add-ons: /hassio before, /config/apps since they became apps. */
  addonsPath: string;
};

export function parseHaAdminSummary(value: unknown): HaAdminSummary | null {
  if (!isRecord(value)) return null;
  return {
    integrations: num(value.integrations) ?? 0,
    integrationsFailed: num(value.integrations_failed) ?? 0,
    integrationsDisabled: num(value.integrations_disabled) ?? 0,
    repairs: num(value.repairs) ?? 0,
    notifications: num(value.notifications) ?? 0,
    logErrors: num(value.log_errors),
    logWarnings: num(value.log_warnings),
    backups: num(value.backups),
    newestBackup: str(value.newest_backup),
    addonsAvailable: value.addons_available === true,
    addonsPath: value.addons_path === '/hassio/dashboard' ? '/hassio/dashboard' : '/config/apps',
  };
}

export type HaIntegrationEntry = {
  entryId: string;
  domain: string;
  name: string;
  title: string;
  state: string;
  reason: string | null;
  disabledBy: string | null;
  devices: number;
  entities: number;
  supportsReload: boolean;
  isCasaUi: boolean;
};

/** Every state Home Assistant reports for an entry that did not start. */
export const FAILED_ENTRY_STATES: ReadonlySet<string> = new Set([
  'setup_error',
  'setup_retry',
  'migration_error',
  'failed_unload',
]);

export function parseHaIntegrations(value: unknown): HaIntegrationEntry[] | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null;
  const entries: HaIntegrationEntry[] = [];
  for (const row of value.entries) {
    if (!isRecord(row)) continue;
    const entryId = str(row.entry_id);
    const domain = str(row.domain);
    if (!entryId || !domain) continue;
    entries.push({
      entryId,
      domain,
      name: str(row.name) ?? domain,
      title: str(row.title) ?? '',
      state: str(row.state) ?? 'not_loaded',
      reason: str(row.reason),
      disabledBy: str(row.disabled_by),
      devices: num(row.devices) ?? 0,
      entities: num(row.entities) ?? 0,
      supportsReload: row.supports_reload === true,
      isCasaUi: row.is_casaui === true,
    });
  }
  return entries;
}

export type HaRepair = {
  domain: string;
  issueId: string;
  severity: string | null;
  title: string | null;
  description: string | null;
  isFixable: boolean;
  ignored: boolean;
  learnMoreUrl: string | null;
  created: string | null;
};

export function parseHaRepairs(value: unknown): HaRepair[] | null {
  if (!isRecord(value) || !Array.isArray(value.issues)) return null;
  const issues: HaRepair[] = [];
  for (const row of value.issues) {
    if (!isRecord(row)) continue;
    const domain = str(row.domain);
    const issueId = str(row.issue_id);
    if (!domain || !issueId) continue;
    const learnMore = str(row.learn_more_url);
    issues.push({
      domain,
      issueId,
      severity: str(row.severity),
      title: str(row.title),
      description: str(row.description),
      isFixable: row.is_fixable === true,
      ignored: row.ignored === true,
      learnMoreUrl: learnMore && /^https:\/\//.test(learnMore) ? learnMore : null,
      created: str(row.created),
    });
  }
  return issues;
}

export type HaBellNotification = {
  notificationId: string;
  title: string | null;
  message: string;
  createdAt: string | null;
};

export function parseHaNotifications(value: unknown): HaBellNotification[] | null {
  if (!isRecord(value) || !Array.isArray(value.notifications)) return null;
  const rows: HaBellNotification[] = [];
  for (const row of value.notifications) {
    if (!isRecord(row)) continue;
    const notificationId = str(row.notification_id);
    if (!notificationId) continue;
    rows.push({
      notificationId,
      title: str(row.title),
      message: str(row.message) ?? '',
      createdAt: str(row.created_at),
    });
  }
  return rows;
}

export type HaLogEntry = {
  name: string;
  level: string;
  message: string;
  source: string | null;
  exception: string | null;
  count: number;
  firstOccurred: string | null;
  timestamp: string | null;
};

export type HaLogListing = { available: boolean; entries: HaLogEntry[] };

export function parseHaLog(value: unknown): HaLogListing | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null;
  const entries: HaLogEntry[] = [];
  for (const row of value.entries) {
    if (!isRecord(row)) continue;
    entries.push({
      name: str(row.name) ?? '',
      level: (str(row.level) ?? '').toUpperCase(),
      message: str(row.message) ?? '',
      source: str(row.source),
      exception: str(row.exception),
      count: num(row.count) ?? 1,
      firstOccurred: str(row.first_occurred),
      timestamp: str(row.timestamp),
    });
  }
  return { available: value.available !== false, entries };
}

export type HaBackup = {
  backupId: string;
  name: string;
  date: string | null;
  size: number | null;
  locations: string[];
  automatic: boolean;
  protected: boolean;
  homeAssistantVersion: string | null;
  addons: number;
};

export type HaBackupListing = {
  available: boolean;
  backups: HaBackup[];
  failedLocations: string[];
  inProgress: boolean;
};

export function parseHaBackups(value: unknown): HaBackupListing | null {
  if (!isRecord(value) || !Array.isArray(value.backups)) return null;
  const backups: HaBackup[] = [];
  for (const row of value.backups) {
    if (!isRecord(row)) continue;
    const backupId = str(row.backup_id);
    if (!backupId) continue;
    backups.push({
      backupId,
      name: str(row.name) ?? backupId,
      date: str(row.date),
      size: num(row.size),
      locations: Array.isArray(row.locations) ? row.locations.filter((item): item is string => typeof item === 'string') : [],
      automatic: row.automatic === true,
      protected: row.protected === true,
      homeAssistantVersion: str(row.homeassistant_version),
      addons: num(row.addons) ?? 0,
    });
  }
  return {
    available: value.available !== false,
    backups,
    failedLocations: Array.isArray(value.agent_errors)
      ? value.agent_errors.filter((item): item is string => typeof item === 'string')
      : [],
    inProgress: value.in_progress === true,
  };
}

/** The signed download address, kept only when it is the backup download route. */
export function parseHaBackupDownload(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const path = str(value.path);
  return path && /^\/api\/backup\/download\/[A-Za-z0-9_.-]{1,128}\?/.test(path) ? path : null;
}

// ── Moving an automation into automations.yaml ───────────────────────────────

export type AutomationSource = {
  movable: boolean;
  // Why it cannot be moved: already_editable, not_found, ambiguous,
  // outside_config, uses_tags, layout, id_taken.
  reason: string | null;
  file: string | null;
  line: number | null;
};

export function parseAutomationSource(value: unknown): AutomationSource | null {
  if (!isRecord(value) || typeof value.movable !== 'boolean') return null;
  return {
    movable: value.movable,
    reason: str(value.reason),
    file: str(value.file),
    line: num(value.line),
  };
}

export type MovedAutomation = { id: string; entityId: string; file: string | null; backup: string | null };

export function parseMovedAutomation(value: unknown): MovedAutomation | null {
  if (!isRecord(value)) return null;
  const id = str(value.id);
  const entityId = str(value.entity_id);
  if (!id || !entityId) return null;
  return { id, entityId, file: str(value.file), backup: str(value.backup) };
}

