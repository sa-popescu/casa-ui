import { isRecord } from '../utils/values';

/**
 * The DIGI România accounts, managed from Settings › Accounts and services ›
 * DIGI (custom_components/casaui/digi_ws.py). DIGI's sign-in has steps: the
 * e-mail address and password, then a code DIGI sends by SMS (or e-mail),
 * then the address when the account has several. The integration holds the
 * sign-in between them under a login_id, and names each choice by its place
 * in the list it gave. Every command answers an administrator only. The
 * panel bridge passes them only in exactly these shapes (validatePanelApiMessage
 * here, isValidDigiMessage in the parent in docs/home-assistant-panel-bridge.md)
 * and the integration checks them again.
 */

export const DIGI_LIST_TYPE = 'casaui/digi/list';
export const DIGI_SIGN_IN_TYPE = 'casaui/digi/sign_in';
export const DIGI_SEND_CODE_TYPE = 'casaui/digi/send_code';
export const DIGI_VERIFY_TYPE = 'casaui/digi/verify';
export const DIGI_ADDRESS_TYPE = 'casaui/digi/address';
export const DIGI_REMOVE_TYPE = 'casaui/digi/remove';

export const DIGI_MESSAGE_TYPES = [
  DIGI_LIST_TYPE,
  DIGI_SIGN_IN_TYPE,
  DIGI_SEND_CODE_TYPE,
  DIGI_VERIFY_TYPE,
  DIGI_ADDRESS_TYPE,
  DIGI_REMOVE_TYPE,
] as const;

export type DigiMessageType = (typeof DIGI_MESSAGE_TYPES)[number];

/** The refusals the integration names by a code in its message (digi_ws.py, ERROR_CODES). */
export const DIGI_ERROR_CODES = [
  'invalid_auth',
  'cannot_connect',
  'code_not_sent',
  'invalid_code',
  'expired',
  'already_configured',
  'wrong_account',
  'not_found',
  'not_loaded',
] as const;
export type DigiErrorCode = (typeof DIGI_ERROR_CODES)[number];

// The same limits as the integration and the parent.
const SUBENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const LOGIN_ID = /^[a-f0-9]{32}$/;
const CHOICE = /^\d{1,2}$/;
const CODE = /^\s*[A-Za-z0-9]{4,10}\s*$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function hasOnlyKeys(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

const isUsername = (value: unknown) =>
  typeof value === 'string' && value.trim().length >= 3 && value.length <= 254 && !CONTROL_CHARACTERS.test(value);
const isPassword = (value: unknown) => typeof value === 'string' && value.length >= 1 && value.length <= 256;
const matches = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value);

export function isDigiMessageType(type: unknown): type is DigiMessageType {
  return typeof type === 'string' && (DIGI_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each command, nothing more. */
export function isValidDigiMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case DIGI_LIST_TYPE:
      return hasOnlyKeys(message, ['type']);
    case DIGI_SIGN_IN_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'username', 'password'], ['subentry_id']) &&
        isUsername(message.username) &&
        isPassword(message.password) &&
        (message.subentry_id === undefined || matches(message.subentry_id, SUBENTRY_ID))
      );
    case DIGI_SEND_CODE_TYPE:
      return hasOnlyKeys(message, ['type', 'login_id', 'method']) && matches(message.login_id, LOGIN_ID) && matches(message.method, CHOICE);
    case DIGI_VERIFY_TYPE:
      return hasOnlyKeys(message, ['type', 'login_id', 'code']) && matches(message.login_id, LOGIN_ID) && matches(message.code, CODE);
    case DIGI_ADDRESS_TYPE:
      return hasOnlyKeys(message, ['type', 'login_id', 'address']) && matches(message.login_id, LOGIN_ID) && matches(message.address, CHOICE);
    case DIGI_REMOVE_TYPE:
      return hasOnlyKeys(message, ['type', 'subentry_id']) && matches(message.subentry_id, SUBENTRY_ID);
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export type DigiAccountStatus = 'ok' | 'signed_out' | 'error' | 'loading';

export type DigiInvoiceSummary = {
  number: string;
  amount: number | null;
  issueDate: string | null;
  dueDate: string | null;
  unpaid: boolean;
};

export type DigiAccount = {
  subentryId: string;
  title: string;
  username: string;
  address: string | null;
  status: DigiAccountStatus;
  amountDue: number | null;
  nextDueDate: string | null;
  unpaid: number;
  latest: DigiInvoiceSummary | null;
  entityIds: string[];
};

const STATUSES: readonly DigiAccountStatus[] = ['ok', 'signed_out', 'error', 'loading'];

function parseLatest(value: unknown): DigiInvoiceSummary | null {
  if (!isRecord(value)) return null;
  const number = str(value.number);
  if (!number) return null;
  return {
    number,
    amount: num(value.amount),
    issueDate: str(value.issue_date),
    dueDate: str(value.due_date),
    unpaid: value.unpaid === true,
  };
}

export function parseDigiAccounts(value: unknown): DigiAccount[] | null {
  if (!isRecord(value) || !Array.isArray(value.accounts)) return null;
  const accounts: DigiAccount[] = [];
  for (const row of value.accounts) {
    if (!isRecord(row)) continue;
    const subentryId = str(row.subentry_id);
    if (!subentryId) continue;
    accounts.push({
      subentryId,
      title: str(row.title) ?? subentryId,
      username: str(row.username) ?? '',
      address: str(row.address),
      status: (STATUSES as readonly unknown[]).includes(row.status) ? (row.status as DigiAccountStatus) : 'error',
      amountDue: num(row.amount_due),
      nextDueDate: str(row.next_due_date),
      unpaid: num(row.unpaid) ?? 0,
      latest: parseLatest(row.latest),
      entityIds: Array.isArray(row.entity_ids) ? row.entity_ids.filter((id): id is string => typeof id === 'string') : [],
    });
  }
  return accounts;
}

export type DigiChoice = { id: string; label: string };
export type DigiMethodChoice = DigiChoice & { kind: 'sms' | 'email' };

/** The next step of a sign-in, as the integration answers each command. */
export type DigiSignInStep =
  | { step: 'method'; loginId: string; methods: DigiMethodChoice[] }
  | { step: 'code'; loginId: string; method: string | null }
  | { step: 'address'; loginId: string; addresses: DigiChoice[] }
  | { step: 'done'; subentryId: string };

function choices(value: unknown): DigiChoice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!isRecord(row) || typeof row.id !== 'string' || !CHOICE.test(row.id)) return [];
    return [{ id: row.id, label: typeof row.label === 'string' ? row.label : '' }];
  });
}

export function parseDigiSignInStep(value: unknown): DigiSignInStep | null {
  if (!isRecord(value)) return null;
  if (value.step === 'done') {
    const subentryId = str(value.subentry_id);
    return subentryId ? { step: 'done', subentryId } : null;
  }
  const loginId = typeof value.login_id === 'string' && LOGIN_ID.test(value.login_id) ? value.login_id : null;
  if (!loginId) return null;
  switch (value.step) {
    case 'method': {
      const kinds = Array.isArray(value.methods) ? value.methods : [];
      const methods = choices(value.methods).map((choice) => {
        const row = kinds.find((item) => isRecord(item) && item.id === choice.id);
        return { ...choice, kind: isRecord(row) && row.kind === 'email' ? ('email' as const) : ('sms' as const) };
      });
      return methods.length > 0 ? { step: 'method', loginId, methods } : null;
    }
    case 'code':
      return { step: 'code', loginId, method: typeof value.method === 'string' ? value.method : null };
    case 'address': {
      const addresses = choices(value.addresses);
      return addresses.length > 0 ? { step: 'address', loginId, addresses } : null;
    }
    default:
      return null;
  }
}

/** The code a refusal names, read from its message (the panel bridge keeps only the message). */
export function digiErrorCode(error: unknown): DigiErrorCode | null {
  const message =
    error instanceof Error
      ? error.message
      : isRecord(error) && typeof error.message === 'string'
        ? error.message
        : '';
  const code = message.trim();
  return (DIGI_ERROR_CODES as readonly string[]).includes(code) ? (code as DigiErrorCode) : null;
}
