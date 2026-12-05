import { isRecord } from '../utils/values';

/**
 * Casa UI's supervisor (custom_components/casaui/supervisor.py): what it fixed
 * and found, on or off, and its AI. Administrators only; part of
 * HA_ADMIN_MESSAGE_TYPES, so the panel bridge passes them only in these
 * shapes (the same checks in the parent's isValidHaAdminMessage).
 */

// Casa UI's supervisor: what it fixed and found, on or off, and its AI
// (custom_components/casaui/supervisor.py).
export const HA_ADMIN_SUPERVISOR_TYPE = 'casaui/ha/supervisor';
export const HA_ADMIN_SUPERVISOR_SET_TYPE = 'casaui/ha/supervisor_set';
export const HA_ADMIN_SUPERVISOR_RUN_TYPE = 'casaui/ha/supervisor_run';
export const HA_ADMIN_SUPERVISOR_CLEAR_TYPE = 'casaui/ha/supervisor_clear';
export const HA_ADMIN_SUPERVISOR_UNDO_TYPE = 'casaui/ha/supervisor_undo';
// Writing to the AI: { type, message, mode? } ("chat": it answers and picks what
// to work on; "fix": it works on every problem in the log now). The answer
// comes at once with asking: true; the AI's reply joins chat when it is done.
export const HA_ADMIN_SUPERVISOR_ASK_TYPE = 'casaui/ha/supervisor_ask';
export const HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE = 'casaui/ha/supervisor_chat_clear';
export const SUPERVISOR_ASK_MAX = 1000;
export type SupervisorAskMode = 'chat' | 'fix';

const ENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const AI_TASK_ENTITY_ID = /^ai_task\.[a-z0-9_]{1,250}$/;
const ROW_ID = /^[0-9a-f]{16}$/;
// Line breaks and tabs are fine in a question; no other control characters.
// eslint-disable-next-line no-control-regex
const ASK_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SUPERVISOR_SET_KEYS = ['enabled', 'ignore', 'unignore', 'ai_enabled', 'ai_entity'] as const;

/** { type } and at least one of the settings, each of its own type. */
export function isValidSupervisorSetMessage(message: Record<string, unknown>): boolean {
  const keys = Object.keys(message).filter((key) => key !== 'type');
  return (
    keys.length >= 1 &&
    keys.every((key) => (SUPERVISOR_SET_KEYS as readonly string[]).includes(key)) &&
    (!('enabled' in message) || typeof message.enabled === 'boolean') &&
    (!('ai_enabled' in message) || typeof message.ai_enabled === 'boolean') &&
    (!('ignore' in message) || (typeof message.ignore === 'string' && ENTRY_ID.test(message.ignore))) &&
    (!('unignore' in message) || (typeof message.unignore === 'string' && ENTRY_ID.test(message.unignore))) &&
    (!('ai_entity' in message) ||
      message.ai_entity === null ||
      (typeof message.ai_entity === 'string' && AI_TASK_ENTITY_ID.test(message.ai_entity)))
  );
}

/** { type, row_id }: takes back the AI's fix of one journal row. */
export function isValidSupervisorUndoMessage(message: Record<string, unknown>): boolean {
  const keys = Object.keys(message);
  return (
    keys.length === 2 &&
    keys.includes('type') &&
    keys.includes('row_id') &&
    typeof message.row_id === 'string' &&
    ROW_ID.test(message.row_id)
  );
}

/** { type, message, mode? }: a question of 1 to 1000 characters, chat or fix. */
export function isValidSupervisorAskMessage(message: Record<string, unknown>): boolean {
  const keys = Object.keys(message);
  const text = message.message;
  return (
    keys.includes('type') &&
    keys.includes('message') &&
    keys.every((key) => key === 'type' || key === 'message' || key === 'mode') &&
    typeof text === 'string' &&
    text.trim().length >= 1 &&
    text.length <= SUPERVISOR_ASK_MAX &&
    !ASK_CONTROL.test(text) &&
    (!('mode' in message) || message.mode === 'chat' || message.mode === 'fix')
  );
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export type SupervisorOutcome = 'fixed' | 'failed' | 'reported';

export type SupervisorRow = {
  id: string;
  at: string | null;
  source: 'casaui' | 'ai';
  kind: string;
  outcome: SupervisorOutcome;
  subject: string;
  detail: string | null;
  entryId: string | null;
  title: string | null;
  message: string | null;
  /** The AI changed something here that can be taken back. */
  undoable: boolean;
};

/** One message of the conversation with the AI, oldest first. */
export type SupervisorChatMessage = {
  id: string;
  at: string | null;
  role: 'person' | 'ai';
  text: string;
  /** The journal rows of what the AI did for this answer. */
  rows: string[];
};

export type SupervisorState = {
  enabled: boolean;
  lastRun: string | null;
  intervalMinutes: number;
  journal: SupervisorRow[];
  chat: SupervisorChatMessage[];
  /** The AI is still answering the last question. */
  asking: boolean;
  ignored: Array<{ entryId: string; title: string }>;
  ai: {
    enabled: boolean;
    entity: string | null;
    entities: string[];
    active: string | null;
    callsToday: number;
    dailyLimit: number;
  };
};

const OUTCOMES: readonly SupervisorOutcome[] = ['fixed', 'failed', 'reported'];

export function parseSupervisor(value: unknown): SupervisorState | null {
  if (!isRecord(value) || !Array.isArray(value.journal)) return null;
  const journal: SupervisorRow[] = [];
  for (const row of value.journal) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    journal.push({
      id: row.id,
      at: str(row.at),
      source: row.source === 'ai' ? 'ai' : 'casaui',
      kind: str(row.kind) ?? '',
      outcome: (OUTCOMES as readonly unknown[]).includes(row.outcome) ? (row.outcome as SupervisorOutcome) : 'reported',
      subject: str(row.subject) ?? '',
      detail: str(row.detail),
      entryId: str(row.entry_id),
      title: str(row.title),
      message: str(row.message),
      undoable: row.undoable === true,
    });
  }
  const ignored = Array.isArray(value.ignored)
    ? value.ignored.flatMap((item) =>
        isRecord(item) && typeof item.entry_id === 'string'
          ? [
              {
                entryId: item.entry_id,
                title: str(item.title) ?? item.entry_id,
              },
            ]
          : [],
      )
    : [];
  const chat: SupervisorChatMessage[] = [];
  for (const item of Array.isArray(value.chat) ? value.chat : []) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.text !== 'string') continue;
    chat.push({
      id: item.id,
      at: str(item.at),
      role: item.role === 'ai' ? 'ai' : 'person',
      text: item.text,
      rows: Array.isArray(item.rows) ? item.rows.filter((row): row is string => typeof row === 'string') : [],
    });
  }
  const ai = isRecord(value.ai) ? value.ai : {};
  return {
    enabled: value.enabled !== false,
    lastRun: str(value.last_run),
    intervalMinutes: num(value.interval_minutes) ?? 5,
    journal,
    chat,
    asking: value.asking === true,
    ignored,
    ai: {
      enabled: ai.enabled !== false,
      entity: str(ai.entity),
      entities: Array.isArray(ai.entities)
        ? ai.entities.filter((item): item is string => typeof item === 'string')
        : [],
      active: str(ai.active),
      callsToday: num(ai.calls_today) ?? 0,
      dailyLimit: num(ai.daily_limit) ?? 0,
    },
  };
}
