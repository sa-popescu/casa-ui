import { isRecord } from '../utils/values';

/**
 * Adding integrations and found devices, the accounts that sign in, and
 * restoring a backup, from Casa UI's Settings (custom_components/casaui/
 * ha_flows.py, ha_users.py, and the restore in ha_admin.py). Administrators
 * only. Part of HA_ADMIN_MESSAGE_TYPES, so the panel bridge passes them only
 * in exactly these shapes (isValidHaSetupMessage here, the same checks in the
 * parent's isValidHaAdminMessage).
 */

export const HA_FLOW_HANDLERS_TYPE = 'casaui/ha/flow_handlers';
export const HA_FLOW_PROGRESS_TYPE = 'casaui/ha/flow_progress';
export const HA_FLOW_START_TYPE = 'casaui/ha/flow_start';
export const HA_FLOW_STEP_TYPE = 'casaui/ha/flow_step';
export const HA_FLOW_ABORT_TYPE = 'casaui/ha/flow_abort';
export const HA_FLOW_IGNORE_TYPE = 'casaui/ha/flow_ignore';
export const HA_USERS_TYPE = 'casaui/ha/users';
export const HA_USER_CREATE_TYPE = 'casaui/ha/user_create';
export const HA_USER_UPDATE_TYPE = 'casaui/ha/user_update';
export const HA_USER_PASSWORD_TYPE = 'casaui/ha/user_password';
export const HA_USER_DELETE_TYPE = 'casaui/ha/user_delete';
export const HA_BACKUP_RESTORE_TYPE = 'casaui/ha/backup_restore';

export const HA_SETUP_MESSAGE_TYPES = [
  HA_FLOW_HANDLERS_TYPE,
  HA_FLOW_PROGRESS_TYPE,
  HA_FLOW_START_TYPE,
  HA_FLOW_STEP_TYPE,
  HA_FLOW_ABORT_TYPE,
  HA_FLOW_IGNORE_TYPE,
  HA_USERS_TYPE,
  HA_USER_CREATE_TYPE,
  HA_USER_UPDATE_TYPE,
  HA_USER_PASSWORD_TYPE,
  HA_USER_DELETE_TYPE,
  HA_BACKUP_RESTORE_TYPE,
] as const;

// The same patterns as the integration and the parent.
export const HA_FLOW_HANDLER = /^[a-z0-9_]{1,64}$/;
export const HA_FLOW_ID = /^[A-Za-z0-9]{1,64}$/;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const FIELD_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const USER_ID = /^[A-Za-z0-9]{1,64}$/;
export const HA_USERNAME = /^[A-Za-z0-9._@-]{1,64}$/;
const BACKUP_ID = /^[A-Za-z0-9_.-]{1,128}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
export const HA_FLOW_INPUT_MAX_CHARS = 32_000;

function within(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

const languageOk = (message: Record<string, unknown>) =>
  !('language' in message) || (typeof message.language === 'string' && LANGUAGE.test(message.language));
const flowIdOk = (value: unknown) => typeof value === 'string' && HA_FLOW_ID.test(value);
const userIdOk = (value: unknown) => typeof value === 'string' && USER_ID.test(value);
const nameOk = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 100 && !CONTROL_CHARACTERS.test(value);
const passwordOk = (value: unknown) => typeof value === 'string' && value.length >= 1 && value.length <= 256;

function scalarOk(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  return Array.isArray(value) && value.length <= 200 && value.every((item) => typeof item === 'string');
}

/** A step's answer: named fields of plain values, a section one level deep. */
export function isValidFlowInput(value: unknown): boolean {
  if (!isRecord(value) || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  const ok = entries.every(
    ([key, item]) =>
      FIELD_NAME.test(key) &&
      (scalarOk(item) ||
        (isRecord(item) && !Array.isArray(item) && Object.entries(item).every(([inner, innerItem]) => FIELD_NAME.test(inner) && scalarOk(innerItem)))),
  );
  if (!ok) return false;
  try {
    return JSON.stringify(value).length <= HA_FLOW_INPUT_MAX_CHARS;
  } catch {
    return false;
  }
}

/** Exactly the documented shape of each command; false for any other type. */
export function isValidHaSetupMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case HA_FLOW_HANDLERS_TYPE:
    case HA_USERS_TYPE:
      return within(message, ['type']);
    case HA_FLOW_PROGRESS_TYPE:
      return within(message, ['type'], ['language']) && languageOk(message);
    case HA_FLOW_START_TYPE:
      return within(message, ['type', 'handler'], ['language']) && typeof message.handler === 'string' && HA_FLOW_HANDLER.test(message.handler) && languageOk(message);
    case HA_FLOW_STEP_TYPE:
      return (
        within(message, ['type', 'flow_id'], ['user_input', 'language']) &&
        flowIdOk(message.flow_id) &&
        languageOk(message) &&
        (!('user_input' in message) || isValidFlowInput(message.user_input))
      );
    case HA_FLOW_ABORT_TYPE:
    case HA_FLOW_IGNORE_TYPE:
      return within(message, ['type', 'flow_id']) && flowIdOk(message.flow_id);
    case HA_USER_CREATE_TYPE:
      return (
        within(message, ['type', 'name', 'username', 'password'], ['admin', 'local_only']) &&
        nameOk(message.name) &&
        typeof message.username === 'string' &&
        HA_USERNAME.test(message.username) &&
        passwordOk(message.password) &&
        (!('admin' in message) || typeof message.admin === 'boolean') &&
        (!('local_only' in message) || typeof message.local_only === 'boolean')
      );
    case HA_USER_UPDATE_TYPE: {
      const changes = ['name', 'admin', 'active', 'local_only'].filter((key) => key in message);
      return (
        within(message, ['type', 'user_id'], ['name', 'admin', 'active', 'local_only']) &&
        userIdOk(message.user_id) &&
        changes.length > 0 &&
        (!('name' in message) || nameOk(message.name)) &&
        ['admin', 'active', 'local_only'].every((key) => !(key in message) || typeof message[key] === 'boolean')
      );
    }
    case HA_USER_PASSWORD_TYPE:
      return within(message, ['type', 'user_id', 'password']) && userIdOk(message.user_id) && passwordOk(message.password);
    case HA_USER_DELETE_TYPE:
      return within(message, ['type', 'user_id']) && userIdOk(message.user_id);
    case HA_BACKUP_RESTORE_TYPE:
      return (
        within(message, ['type', 'backup_id'], ['everything', 'password']) &&
        typeof message.backup_id === 'string' &&
        BACKUP_ID.test(message.backup_id) &&
        (!('everything' in message) || typeof message.everything === 'boolean') &&
        (!('password' in message) || passwordOk(message.password))
      );
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export type HaFlowHandler = { domain: string; handler: string; name: string; helper: boolean };

export function parseHaFlowHandlers(value: unknown): HaFlowHandler[] | null {
  if (!isRecord(value) || !Array.isArray(value.handlers)) return null;
  const rows: HaFlowHandler[] = [];
  for (const row of value.handlers) {
    if (!isRecord(row)) continue;
    const domain = str(row.domain);
    const handler = str(row.handler);
    if (!domain || !handler || !HA_FLOW_HANDLER.test(handler)) continue;
    rows.push({ domain, handler, name: str(row.name) || domain, helper: row.kind === 'helper' });
  }
  return rows;
}

export type HaFoundFlow = { flowId: string; handler: string; name: string; title: string; canIgnore: boolean };

export function parseHaFlowProgress(value: unknown): HaFoundFlow[] | null {
  if (!isRecord(value) || !Array.isArray(value.flows)) return null;
  const rows: HaFoundFlow[] = [];
  for (const row of value.flows) {
    if (!isRecord(row)) continue;
    const flowId = str(row.flow_id);
    const handler = str(row.handler);
    if (!flowId || !HA_FLOW_ID.test(flowId) || !handler) continue;
    const name = str(row.name) || handler;
    rows.push({ flowId, handler, name, title: str(row.title) || name, canIgnore: row.can_ignore === true });
  }
  return rows;
}

export type HaFlowFieldKind = 'text' | 'textarea' | 'password' | 'number' | 'boolean' | 'select' | 'multiselect' | 'constant' | 'section' | 'unsupported';
const FIELD_KINDS: readonly HaFlowFieldKind[] = ['text', 'textarea', 'password', 'number', 'boolean', 'select', 'multiselect', 'constant', 'section', 'unsupported'];

export type HaFlowField = {
  name: string;
  label: string;
  help: string | null;
  required: boolean;
  kind: HaFlowFieldKind;
  default: unknown;
  options: Array<{ value: string; label: string }>;
  min: number | null;
  max: number | null;
  step: number | 'any';
  unit: string | null;
  inputType: string | null;
  custom: boolean;
  collapsed: boolean;
  fields: HaFlowField[];
};

function parseField(value: unknown, depth: number): HaFlowField | null {
  if (!isRecord(value)) return null;
  const name = str(value.name);
  if (!name || !FIELD_NAME.test(name)) return null;
  const kind = FIELD_KINDS.includes(value.kind as HaFlowFieldKind) ? (value.kind as HaFlowFieldKind) : 'unsupported';
  const options = Array.isArray(value.options)
    ? value.options.flatMap((option) => {
        if (!isRecord(option) || typeof option.value !== 'string') return [];
        return [{ value: option.value, label: str(option.label) || option.value }];
      })
    : [];
  const step = value.step === 'any' ? 'any' : num(value.step) ?? 'any';
  const inputType = str(value.inputType);
  return {
    name,
    label: str(value.label) || name,
    help: str(value.help),
    required: value.required === true,
    kind: kind === 'section' && depth > 0 ? 'unsupported' : kind,
    default: value.default,
    options,
    min: num(value.min),
    max: num(value.max),
    step,
    unit: str(value.unit),
    inputType: inputType && ['email', 'url', 'tel', 'number'].includes(inputType) ? inputType : null,
    custom: value.custom === true,
    collapsed: value.collapsed === true,
    fields: kind === 'section' && depth === 0 && Array.isArray(value.fields) ? value.fields.flatMap((child) => parseField(child, 1) ?? []) : [],
  };
}

export type HaFlowStepKind = 'form' | 'menu' | 'abort' | 'create_entry' | 'external' | 'external_done' | 'progress' | 'progress_done';

export type HaFlowView = {
  flowId: string;
  handler: string;
  name: string;
  kind: HaFlowStepKind;
  stepId: string;
  title: string | null;
  description: string | null;
  fields: HaFlowField[];
  errors: Record<string, string>;
  menu: Array<{ value: string; label: string }>;
  reason: string | null;
  entryTitle: string | null;
  url: string | null;
};

const STEP_KINDS: readonly HaFlowStepKind[] = ['form', 'menu', 'abort', 'create_entry', 'external', 'external_done', 'progress', 'progress_done'];

export function parseHaFlowView(value: unknown): HaFlowView | null {
  if (!isRecord(value)) return null;
  const flowId = str(value.flow_id);
  const kind = STEP_KINDS.includes(value.type as HaFlowStepKind) ? (value.type as HaFlowStepKind) : null;
  if (!flowId || !kind) return null;
  const errors: Record<string, string> = {};
  if (isRecord(value.errors)) {
    for (const [key, text] of Object.entries(value.errors)) if (typeof text === 'string') errors[key] = text;
  }
  const url = str(value.url);
  return {
    flowId,
    handler: str(value.handler) ?? '',
    name: str(value.name) || str(value.handler) || '',
    kind,
    stepId: str(value.step_id) ?? '',
    title: str(value.title),
    description: str(value.description),
    fields: Array.isArray(value.fields) ? value.fields.flatMap((field) => parseField(field, 0) ?? []) : [],
    errors,
    menu: Array.isArray(value.menu)
      ? value.menu.flatMap((option) => (isRecord(option) && typeof option.value === 'string' ? [{ value: option.value, label: str(option.label) || option.value }] : []))
      : [],
    reason: str(value.reason),
    entryTitle: str(value.entry_title),
    url: url && /^https?:\/\//.test(url) ? url : null,
  };
}

export type HaUser = {
  id: string;
  name: string;
  username: string | null;
  admin: boolean;
  owner: boolean;
  active: boolean;
  localOnly: boolean;
  me: boolean;
};

export function parseHaUsers(value: unknown): { users: HaUser[]; iAmOwner: boolean } | null {
  if (!isRecord(value) || !Array.isArray(value.users)) return null;
  const users: HaUser[] = [];
  for (const row of value.users) {
    if (!isRecord(row)) continue;
    const id = str(row.id);
    if (!id || !USER_ID.test(id)) continue;
    users.push({
      id,
      name: str(row.name) || str(row.username) || id,
      username: str(row.username),
      admin: row.admin === true,
      owner: row.owner === true,
      active: row.active !== false,
      localOnly: row.local_only === true,
      me: row.me === true,
    });
  }
  return { users, iAmOwner: value.i_am_owner === true };
}
