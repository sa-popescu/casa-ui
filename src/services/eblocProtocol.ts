import { isRecord } from '../utils/values';

/**
 * The e-bloc.ro apartments, managed from Settings › e-bloc.ro
 * (custom_components/casaui/ebloc_ws.py): listed, added with the portal's
 * e-mail address and password, given a new password, removed. Every command
 * answers an administrator only. The panel bridge passes them only in exactly
 * these shapes (validatePanelApiMessage here, isValidEblocMessage in the parent
 * in docs/home-assistant-panel-bridge.md) and the integration checks them again.
 */

export const EBLOC_LIST_TYPE = 'casaui/ebloc/list';
export const EBLOC_APARTMENTS_TYPE = 'casaui/ebloc/apartments';
export const EBLOC_ADD_TYPE = 'casaui/ebloc/add';
export const EBLOC_UPDATE_TYPE = 'casaui/ebloc/update';
export const EBLOC_REMOVE_TYPE = 'casaui/ebloc/remove';

export const EBLOC_MESSAGE_TYPES = [
  EBLOC_LIST_TYPE,
  EBLOC_APARTMENTS_TYPE,
  EBLOC_ADD_TYPE,
  EBLOC_UPDATE_TYPE,
  EBLOC_REMOVE_TYPE,
] as const;

export type EblocMessageType = (typeof EBLOC_MESSAGE_TYPES)[number];

/** The refusals the integration names by a code in its message (ebloc_ws.py, ERROR_CODES). */
export const EBLOC_ERROR_CODES = [
  'invalid_auth',
  'cannot_connect',
  'no_apartments',
  'already_configured',
  'apartment_missing',
  'not_found',
  'not_loaded',
] as const;
export type EblocErrorCode = (typeof EBLOC_ERROR_CODES)[number];

// The same limits as the integration and the parent.
const APARTMENT_KEY = /^\d{1,12}_\d{1,12}$/;
const SUBENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key)) && keys.every((key) => key in message);
}

function isUsername(value: unknown) {
  return typeof value === 'string' && value.trim().length >= 3 && value.length <= 254 && !CONTROL_CHARACTERS.test(value);
}

function isPassword(value: unknown) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 256;
}

export function isEblocMessageType(type: unknown): type is EblocMessageType {
  return typeof type === 'string' && (EBLOC_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each command, nothing more. */
export function isValidEblocMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case EBLOC_LIST_TYPE:
      return hasOnlyKeys(message, ['type']);
    case EBLOC_APARTMENTS_TYPE:
      return hasOnlyKeys(message, ['type', 'username', 'password']) && isUsername(message.username) && isPassword(message.password);
    case EBLOC_ADD_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'username', 'password', 'apartment']) &&
        isUsername(message.username) &&
        isPassword(message.password) &&
        typeof message.apartment === 'string' &&
        APARTMENT_KEY.test(message.apartment)
      );
    case EBLOC_UPDATE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'subentry_id', 'username', 'password']) &&
        typeof message.subentry_id === 'string' &&
        SUBENTRY_ID.test(message.subentry_id) &&
        isUsername(message.username) &&
        isPassword(message.password)
      );
    case EBLOC_REMOVE_TYPE:
      return hasOnlyKeys(message, ['type', 'subentry_id']) && typeof message.subentry_id === 'string' && SUBENTRY_ID.test(message.subentry_id);
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export type EblocAccountStatus = 'ok' | 'auth_failed' | 'error' | 'loading';

export type EblocAccount = {
  subentryId: string;
  title: string;
  username: string;
  status: EblocAccountStatus;
  amountDue: number | null;
  paymentDueDate: string | null;
  meters: number;
  readingOpen: boolean;
  entityIds: string[];
};

const STATUSES: readonly EblocAccountStatus[] = ['ok', 'auth_failed', 'error', 'loading'];

export function parseEblocAccounts(value: unknown): EblocAccount[] | null {
  if (!isRecord(value) || !Array.isArray(value.accounts)) return null;
  const accounts: EblocAccount[] = [];
  for (const row of value.accounts) {
    if (!isRecord(row)) continue;
    const subentryId = str(row.subentry_id);
    if (!subentryId) continue;
    accounts.push({
      subentryId,
      title: str(row.title) ?? subentryId,
      username: str(row.username) ?? '',
      status: (STATUSES as readonly unknown[]).includes(row.status) ? (row.status as EblocAccountStatus) : 'error',
      amountDue: num(row.amount_due),
      paymentDueDate: str(row.payment_due_date),
      meters: num(row.meters) ?? 0,
      readingOpen: row.reading_open === true,
      entityIds: Array.isArray(row.entity_ids) ? row.entity_ids.filter((id): id is string => typeof id === 'string') : [],
    });
  }
  return accounts;
}

export type EblocApartmentChoice = { key: string; title: string; added: boolean };

export function parseEblocApartments(value: unknown): EblocApartmentChoice[] | null {
  if (!isRecord(value) || !Array.isArray(value.apartments)) return null;
  const apartments: EblocApartmentChoice[] = [];
  for (const row of value.apartments) {
    if (!isRecord(row)) continue;
    const key = str(row.key);
    if (!key || !APARTMENT_KEY.test(key)) continue;
    apartments.push({ key, title: str(row.title) ?? key, added: row.added === true });
  }
  return apartments;
}

/** The code a refusal names, read from its message (the panel bridge keeps only the message). */
export function eblocErrorCode(error: unknown): EblocErrorCode | null {
  const message =
    error instanceof Error
      ? error.message
      : isRecord(error) && typeof error.message === 'string'
        ? error.message
        : '';
  const code = message.trim();
  return (EBLOC_ERROR_CODES as readonly string[]).includes(code) ? (code as EblocErrorCode) : null;
}
