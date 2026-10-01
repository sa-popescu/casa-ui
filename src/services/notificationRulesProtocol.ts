import { isRecord } from '../utils/values';
/**
 * Casa UI's actionable notifications, as the integration takes them
 * (custom_components/casaui/notification_rules.py and notifications.py).
 *
 * The rules are one document the integration stores with compare-and-set and
 * runs itself, so they work with the app closed:
 *
 * - `casaui/notifications/get` `{}` answers the document with its fingerprint,
 *   the people and companion app devices that can receive notifications, the
 *   status of each rule and the language the texts are sent in;
 * - `casaui/notifications/set` `{ value, expected_fingerprint }` stores the
 *   rules if nobody changed them meanwhile, or answers `conflict`;
 * - `casaui/notifications/test` `{ recipient }` sends one test notification;
 * - `casaui/notifications/history` `{}` answers the last 100 sends and presses;
 * - `casaui/notifications/summary` `{}` answers the rules as any member may
 *   read them: what each watches, on or off, who receives it by name.
 *
 * The summary is for every signed-in user, the other four for administrators. The panel bridge passes them only in
 * exactly these shapes (useHaPanelBridgeConnection.ts and the parent in
 * docs/home-assistant-panel-bridge.md), and the integration checks again.
 */

export const NOTIFICATIONS_GET_TYPE = 'casaui/notifications/get';
export const NOTIFICATIONS_SET_TYPE = 'casaui/notifications/set';
export const NOTIFICATIONS_TEST_TYPE = 'casaui/notifications/test';
export const NOTIFICATIONS_HISTORY_TYPE = 'casaui/notifications/history';
export const NOTIFICATIONS_SUMMARY_TYPE = 'casaui/notifications/summary';

export const NOTIFICATIONS_SCHEMA = 'casaui-notifications';
export const NOTIFICATIONS_VERSION = 1;
/** The store refuses larger documents; the bridge refuses them first. */
export const NOTIFICATIONS_MAX_CHARS = 1_048_576;

export const NOTIFICATION_RULE_KINDS = [
  'left_open',
  'left_on',
  'unavailable',
  'low_battery',
  'safety',
  'custom',
] as const;
export type NotificationRuleKind = (typeof NOTIFICATION_RULE_KINDS)[number];

export const LEFT_ON_MODES = ['away', 'duration'] as const;
export type LeftOnMode = (typeof LEFT_ON_MODES)[number];

/** The buttons a custom rule may offer: nothing opens, unlocks or disarms. */
export const CUSTOM_ACTION_VERBS = ['off', 'on', 'close', 'lock'] as const;
export type CustomActionVerb = (typeof CUSTOM_ACTION_VERBS)[number];

export const NOTIFICATION_LIMITS = {
  rules: 50,
  entities: 50,
  recipients: 10,
  name: 60,
  state: 64,
  message: 160,
} as const;

export const MINUTES_BOUNDS: Record<Exclude<NotificationRuleKind, 'left_on'>, readonly [number, number]> = {
  left_open: [1, 1440],
  unavailable: [1, 1440],
  low_battery: [0, 0],
  safety: [0, 0],
  custom: [0, 1440],
};
export const LEFT_ON_MINUTES_BOUNDS: Record<LeftOnMode, readonly [number, number]> = {
  away: [0, 240],
  duration: [30, 2880],
};
export const REPEAT_BOUNDS = [15, 1440] as const;
export const SAFETY_REPEAT_BOUNDS = [5, 1440] as const;
export const THRESHOLD_BOUNDS = [5, 50] as const;

/** Which entities each template may watch; null: any. */
export const KIND_DOMAINS: Record<NotificationRuleKind, readonly string[] | null> = {
  left_open: ['binary_sensor', 'cover'],
  left_on: ['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean', 'humidifier'],
  unavailable: null,
  low_battery: ['sensor', 'binary_sensor'],
  safety: ['binary_sensor'],
  custom: null,
};
/** Low battery and safety rules without entities watch every matching sensor. */
export const AUTO_ENTITY_KINDS: readonly NotificationRuleKind[] = ['low_battery', 'safety'];

/** The domains each custom button can act on. */
export const VERB_DOMAINS: Record<CustomActionVerb, readonly string[]> = {
  off: ['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean', 'humidifier', 'siren'],
  on: ['light', 'switch', 'fan', 'input_boolean', 'humidifier'],
  close: ['cover', 'valve'],
  lock: ['lock'],
};

export const RULE_ID_PATTERN = /^[a-z0-9]{1,24}$/;
export const ENTITY_ID_PATTERN = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}$/;
export const PERSON_RECIPIENT_PATTERN = /^person\.[a-z0-9_]{1,64}$/;
export const DEVICE_RECIPIENT_PATTERN = /^mobile_app_[a-z0-9_]{1,64}$/;
export const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;
// eslint-disable-next-line no-control-regex -- one line of plain text, like the integration checks
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export type QuietHours = { start: string; end: string };
export type CustomAction = { verb: CustomActionVerb; entity_id: string | null };

type RuleBase = {
  id: string;
  name: string;
  enabled: boolean;
  entities: string[];
  minutes: number;
  recipients: string[];
  quiet_hours: QuietHours | null;
  repeat_minutes: number | null;
};

export type LeftOpenRule = RuleBase & { kind: 'left_open' };
export type LeftOnRule = RuleBase & { kind: 'left_on'; mode: LeftOnMode };
export type UnavailableRule = RuleBase & { kind: 'unavailable' };
export type LowBatteryRule = RuleBase & { kind: 'low_battery'; threshold: number };
export type SafetyRule = RuleBase & { kind: 'safety' };
export type CustomRule = RuleBase & {
  kind: 'custom';
  state: string;
  action: CustomAction | null;
  message: string;
};
export type NotificationRule =
  | LeftOpenRule
  | LeftOnRule
  | UnavailableRule
  | LowBatteryRule
  | SafetyRule
  | CustomRule;

export type NotificationsDocument = {
  schema: typeof NOTIFICATIONS_SCHEMA;
  version: typeof NOTIFICATIONS_VERSION;
  rules: NotificationRule[];
};

const COMMON_FIELDS = [
  'id',
  'kind',
  'name',
  'enabled',
  'entities',
  'minutes',
  'recipients',
  'quiet_hours',
  'repeat_minutes',
] as const;
const KIND_FIELDS: Record<NotificationRuleKind, readonly string[]> = {
  left_open: [],
  left_on: ['mode'],
  unavailable: [],
  low_battery: ['threshold'],
  safety: [],
  custom: ['state', 'action', 'message'],
};

function hasExactlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

function isBoundedInt(value: unknown, [low, high]: readonly [number, number]) {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
}

function isPlainText(value: unknown, max: number, required: boolean): value is string {
  return (
    typeof value === 'string' &&
    value.length <= max &&
    (!required || value.trim().length > 0) &&
    !CONTROL_CHARACTERS.test(value)
  );
}

function isUniqueList(value: unknown, max: number, item: (entry: unknown) => boolean): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= max &&
    value.every(item) &&
    new Set(value).size === value.length
  );
}

export function isNotificationRuleKind(value: unknown): value is NotificationRuleKind {
  return typeof value === 'string' && (NOTIFICATION_RULE_KINDS as readonly string[]).includes(value);
}

export function isNotificationRecipient(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (PERSON_RECIPIENT_PATTERN.test(value) || DEVICE_RECIPIENT_PATTERN.test(value))
  );
}

export function entityDomain(entityId: string) {
  return entityId.split('.', 1)[0]!;
}

/**
 * The first problem of one rule, in English like the integration's own
 * message, or null. The editor shows its own translated hints; this is the
 * contract the bridge and the store enforce.
 */
export function notificationRuleProblem(rule: unknown): string | null {
  if (!isRecord(rule)) return 'a rule must be an object';
  const kind = rule.kind;
  if (!isNotificationRuleKind(kind)) return 'unknown kind';
  if (!hasExactlyKeys(rule, [...COMMON_FIELDS, ...KIND_FIELDS[kind]])) return 'the fields do not match the template';
  if (typeof rule.id !== 'string' || !RULE_ID_PATTERN.test(rule.id) || rule.id === 'test') return 'invalid id';
  if (!isPlainText(rule.name, NOTIFICATION_LIMITS.name, false)) return 'invalid name';
  if (typeof rule.enabled !== 'boolean') return 'enabled must be a boolean';
  const entityOk = (entry: unknown) => typeof entry === 'string' && ENTITY_ID_PATTERN.test(entry);
  if (!isUniqueList(rule.entities, NOTIFICATION_LIMITS.entities, entityOk)) return 'invalid entities';
  const entities = rule.entities as string[];
  if (entities.length === 0 && !AUTO_ENTITY_KINDS.includes(kind)) return 'at least one entity';
  const domains = KIND_DOMAINS[kind];
  if (domains && entities.some((entityId) => !domains.includes(entityDomain(entityId)))) return 'an entity of the wrong domain';
  if (kind === 'left_on') {
    if (rule.mode !== 'away' && rule.mode !== 'duration') return 'invalid mode';
    if (!isBoundedInt(rule.minutes, LEFT_ON_MINUTES_BOUNDS[rule.mode])) return 'minutes out of bounds';
  } else if (!isBoundedInt(rule.minutes, MINUTES_BOUNDS[kind])) {
    return 'minutes out of bounds';
  }
  if (!isUniqueList(rule.recipients, NOTIFICATION_LIMITS.recipients, isNotificationRecipient)) return 'invalid recipients';
  if ((rule.recipients as string[]).length === 0) return 'at least one recipient';
  const quiet = rule.quiet_hours;
  if (quiet !== null) {
    if (!isRecord(quiet) || !hasExactlyKeys(quiet, ['start', 'end'])) return 'invalid quiet hours';
    if (typeof quiet.start !== 'string' || !CLOCK_TIME_PATTERN.test(quiet.start)) return 'invalid quiet hours';
    if (typeof quiet.end !== 'string' || !CLOCK_TIME_PATTERN.test(quiet.end)) return 'invalid quiet hours';
    if (quiet.start === quiet.end) return 'quiet hours must start and end at different times';
  }
  if (rule.repeat_minutes !== null) {
    if (kind === 'low_battery') return 'a low battery rule cannot repeat';
    if (!isBoundedInt(rule.repeat_minutes, kind === 'safety' ? SAFETY_REPEAT_BOUNDS : REPEAT_BOUNDS)) {
      return 'repeat out of bounds';
    }
  }
  if (kind === 'low_battery' && !isBoundedInt(rule.threshold, THRESHOLD_BOUNDS)) return 'threshold out of bounds';
  if (kind === 'custom') {
    if (!isPlainText(rule.state, NOTIFICATION_LIMITS.state, true)) return 'invalid state';
    if (!isPlainText(rule.message, NOTIFICATION_LIMITS.message, false)) return 'invalid message';
    const action = rule.action;
    if (action !== null) {
      if (!isRecord(action) || !hasExactlyKeys(action, ['verb', 'entity_id'])) return 'invalid action';
      const verb = action.verb;
      if (typeof verb !== 'string' || !(CUSTOM_ACTION_VERBS as readonly string[]).includes(verb)) return 'invalid action';
      const allowed = VERB_DOMAINS[verb as CustomActionVerb];
      if (action.entity_id !== null) {
        if (typeof action.entity_id !== 'string' || !ENTITY_ID_PATTERN.test(action.entity_id)) return 'invalid action';
        if (!allowed.includes(entityDomain(action.entity_id))) return 'the action cannot act on that entity';
      } else if (entities.some((entityId) => !allowed.includes(entityDomain(entityId)))) {
        return 'the action cannot act on the watched entities';
      }
    }
  }
  return null;
}

/** The first problem of a whole document, or null when the integration takes it. */
export function notificationsDocumentProblem(value: unknown): string | null {
  if (!isRecord(value) || !hasExactlyKeys(value, ['schema', 'version', 'rules'])) {
    return 'the document must have exactly schema, version and rules';
  }
  if (value.schema !== NOTIFICATIONS_SCHEMA || value.version !== NOTIFICATIONS_VERSION) return 'unknown schema';
  if (!Array.isArray(value.rules) || value.rules.length > NOTIFICATION_LIMITS.rules) return 'invalid rule list';
  for (const [index, rule] of value.rules.entries()) {
    const problem = notificationRuleProblem(rule);
    if (problem) return `rules[${index}]: ${problem}`;
  }
  const ids = value.rules.map((rule) => (rule as { id: string }).id);
  if (new Set(ids).size !== ids.length) return 'two rules have the same id';
  return null;
}

export function isValidNotificationsDocument(value: unknown): value is NotificationsDocument {
  return notificationsDocumentProblem(value) === null;
}

export function emptyNotificationsDocument(): NotificationsDocument {
  return { schema: NOTIFICATIONS_SCHEMA, version: NOTIFICATIONS_VERSION, rules: [] };
}

// ── The bridge's exact shapes ────────────────────────────────────────────────

/** Exactly `{ type }` (get, history and the members' summary). */
export function isValidNotificationsReadMessage(message: Record<string, unknown>): boolean {
  return (
    (message.type === NOTIFICATIONS_GET_TYPE ||
      message.type === NOTIFICATIONS_HISTORY_TYPE ||
      message.type === NOTIFICATIONS_SUMMARY_TYPE) &&
    hasOnlyKeys(message, ['type'])
  );
}

/** Exactly `{ type, recipient }` with a person or a companion app device. */
export function isValidNotificationsTestMessage(message: Record<string, unknown>): boolean {
  return (
    message.type === NOTIFICATIONS_TEST_TYPE &&
    hasOnlyKeys(message, ['type', 'recipient']) &&
    isNotificationRecipient(message.recipient)
  );
}

/** Exactly `{ type, value, expected_fingerprint }` with a valid document. */
export function isValidNotificationsSetMessage(message: Record<string, unknown>): boolean {
  if (message.type !== NOTIFICATIONS_SET_TYPE) return false;
  if (!hasOnlyKeys(message, ['type', 'value', 'expected_fingerprint'])) return false;
  if (!('value' in message) || !('expected_fingerprint' in message)) return false;
  const fingerprint = message.expected_fingerprint;
  if (fingerprint !== null && !(typeof fingerprint === 'string' && FINGERPRINT_PATTERN.test(fingerprint))) return false;
  if (!isValidNotificationsDocument(message.value)) return false;
  try {
    const encoded = JSON.stringify(message.value);
    return typeof encoded === 'string' && encoded.length <= NOTIFICATIONS_MAX_CHARS;
  } catch {
    return false;
  }
}

// ── Answers ──────────────────────────────────────────────────────────────────

export type NotificationPerson = { id: string; name: string; services: string[] };
export type NotificationDevice = { id: string; name: string; person: string | null };
export type NotificationRecipients = { people: NotificationPerson[]; devices: NotificationDevice[] };
export type NotificationRuleStatus = {
  lastSentAt: string | null;
  entities: number;
  active: number;
  snoozed: number;
};

export type NotificationsStored = {
  document: NotificationsDocument;
  /** null while the house has no rules document yet. */
  fingerprint: string | null;
  revision: number;
  updatedAt: string | null;
};

export type NotificationsSnapshot = NotificationsStored & {
  recipients: NotificationRecipients;
  ruleStatus: Record<string, NotificationRuleStatus>;
  /** The language Home Assistant sends the texts in. */
  language: string;
};

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function count(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
}

/** The stored part of a get or set answer, trusting nothing. */
export function parseNotificationsStored(value: unknown): NotificationsStored | null {
  if (!isRecord(value) || value.document !== 'notifications') return null;
  const raw = value.value;
  let document: NotificationsDocument;
  if (raw === null) document = emptyNotificationsDocument();
  else if (isValidNotificationsDocument(raw)) document = raw;
  else return null;
  const fingerprint = value.fingerprint;
  if (raw === null ? fingerprint !== null : !(typeof fingerprint === 'string' && FINGERPRINT_PATTERN.test(fingerprint))) {
    return null;
  }
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0) return null;
  return {
    document,
    fingerprint: fingerprint as string | null,
    revision: Number(value.revision),
    updatedAt: text(value.updated_at, 64),
  };
}

function parseRecipients(value: unknown): NotificationRecipients {
  const people: NotificationPerson[] = [];
  const devices: NotificationDevice[] = [];
  if (isRecord(value)) {
    for (const person of Array.isArray(value.people) ? value.people.slice(0, 100) : []) {
      if (!isRecord(person) || typeof person.id !== 'string' || !PERSON_RECIPIENT_PATTERN.test(person.id)) continue;
      const services = Array.isArray(person.services)
        ? person.services.filter((service): service is string => typeof service === 'string' && DEVICE_RECIPIENT_PATTERN.test(service))
        : [];
      people.push({ id: person.id, name: text(person.name, 200) ?? person.id, services });
    }
    for (const device of Array.isArray(value.devices) ? value.devices.slice(0, 100) : []) {
      if (!isRecord(device) || typeof device.id !== 'string' || !DEVICE_RECIPIENT_PATTERN.test(device.id)) continue;
      const person = typeof device.person === 'string' && PERSON_RECIPIENT_PATTERN.test(device.person) ? device.person : null;
      devices.push({ id: device.id, name: text(device.name, 200) ?? device.id, person });
    }
  }
  return { people, devices };
}

function parseRuleStatus(value: unknown): Record<string, NotificationRuleStatus> {
  const result: Record<string, NotificationRuleStatus> = {};
  if (!isRecord(value)) return result;
  for (const [id, raw] of Object.entries(value)) {
    if (!RULE_ID_PATTERN.test(id) || !isRecord(raw)) continue;
    const lastSentAt = text(raw.last_sent_at, 64);
    result[id] = {
      lastSentAt: lastSentAt && Number.isFinite(Date.parse(lastSentAt)) ? lastSentAt : null,
      entities: count(raw.entities),
      active: count(raw.active),
      snoozed: count(raw.snoozed),
    };
  }
  return result;
}

/** The answer of casaui/notifications/get. */
export function parseNotificationsSnapshot(value: unknown): NotificationsSnapshot | null {
  const stored = parseNotificationsStored(value);
  if (!stored || !isRecord(value)) return null;
  return {
    ...stored,
    recipients: parseRecipients(value.recipients),
    ruleStatus: parseRuleStatus(value.rule_status),
    language: text(value.language, 16) ?? 'en',
  };
}

export type NotificationsWriteAnswer = { status: 'saved' | 'conflict'; stored: NotificationsStored };

/** The answer of casaui/notifications/set. */
export function parseNotificationsWriteAnswer(value: unknown): NotificationsWriteAnswer | null {
  if (!isRecord(value) || (value.status !== 'saved' && value.status !== 'conflict')) return null;
  const stored = parseNotificationsStored(value);
  return stored ? { status: value.status, stored } : null;
}

export const NOTIFICATION_TEST_STATUSES = ['sent', 'partial', 'failed', 'no_recipients', 'throttled'] as const;
export type NotificationTestStatus = (typeof NOTIFICATION_TEST_STATUSES)[number];
export type NotificationTestAnswer = { status: NotificationTestStatus; targets: string[] };

/** The answer of casaui/notifications/test. */
export function parseNotificationTestAnswer(value: unknown): NotificationTestAnswer | null {
  if (!isRecord(value) || !(NOTIFICATION_TEST_STATUSES as readonly unknown[]).includes(value.status)) return null;
  const targets = Array.isArray(value.targets)
    ? value.targets.filter((target): target is string => typeof target === 'string').slice(0, 20)
    : [];
  return { status: value.status as NotificationTestStatus, targets };
}

export const NOTIFICATION_HISTORY_EVENTS = ['notification', 'action', 'test'] as const;
export type NotificationHistoryEvent = (typeof NOTIFICATION_HISTORY_EVENTS)[number];
export const NOTIFICATION_HISTORY_OUTCOMES = [
  'sending',
  'sent',
  'partial',
  'failed',
  'throttled',
  'no_recipients',
  'expired',
  'refused',
  'received',
  'snoozed',
  'acknowledged',
  'done',
] as const;
export type NotificationHistoryOutcome = (typeof NOTIFICATION_HISTORY_OUTCOMES)[number];

export type NotificationHistoryEntry = {
  at: string;
  event: NotificationHistoryEvent;
  ruleId: string | null;
  ruleName: string;
  ruleKind: NotificationRuleKind | null;
  entityId: string | null;
  entityName: string | null;
  recipients: string[];
  outcome: NotificationHistoryOutcome;
  verb: string | null;
  userName: string | null;
};

function parseHistoryEntry(value: unknown): NotificationHistoryEntry | null {
  if (!isRecord(value)) return null;
  const at = text(value.at, 64);
  if (!at || !Number.isFinite(Date.parse(at))) return null;
  if (!(NOTIFICATION_HISTORY_EVENTS as readonly unknown[]).includes(value.event)) return null;
  if (!(NOTIFICATION_HISTORY_OUTCOMES as readonly unknown[]).includes(value.outcome)) return null;
  return {
    at,
    event: value.event as NotificationHistoryEvent,
    ruleId: text(value.rule_id, 24),
    ruleName: text(value.rule_name, NOTIFICATION_LIMITS.name) ?? '',
    ruleKind: isNotificationRuleKind(value.rule_kind) ? value.rule_kind : null,
    entityId: text(value.entity_id, 255),
    entityName: text(value.entity_name, 255),
    recipients: Array.isArray(value.recipients)
      ? value.recipients.filter((item): item is string => typeof item === 'string').slice(0, 20)
      : [],
    outcome: value.outcome as NotificationHistoryOutcome,
    verb: text(value.verb, 16),
    userName: text(value.user_name, 200),
  };
}

/** The answer of casaui/notifications/history, newest first. */
export function parseNotificationsHistory(value: unknown): NotificationHistoryEntry[] | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null;
  return value.entries
    .slice(0, 200)
    .map(parseHistoryEntry)
    .filter((entry): entry is NotificationHistoryEntry => entry !== null);
}

/** A rule as every signed-in user may read it (casaui/notifications/summary). */
export type NotificationRuleOverview = {
  id: string;
  kind: NotificationRuleKind;
  name: string;
  enabled: boolean;
  entities: string[];
  minutes: number;
  mode: LeftOnMode | null;
  threshold: number | null;
  state: string | null;
  /** The custom button's verb, if the rule has one. */
  action: CustomActionVerb | null;
  quietHours: QuietHours | null;
  repeatMinutes: number | null;
  /** Who receives it, by name. */
  recipients: string[];
};

function wholeOrNull(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseOverview(value: unknown): NotificationRuleOverview | null {
  if (!isRecord(value) || !isNotificationRuleKind(value.kind)) return null;
  if (typeof value.id !== 'string' || !RULE_ID_PATTERN.test(value.id) || typeof value.enabled !== 'boolean') return null;
  const minutes = wholeOrNull(value.minutes);
  if (minutes === null || !Array.isArray(value.entities) || !Array.isArray(value.recipients)) return null;
  const quiet = value.quiet_hours;
  const quietHours =
    isRecord(quiet) && typeof quiet.start === 'string' && CLOCK_TIME_PATTERN.test(quiet.start) &&
    typeof quiet.end === 'string' && CLOCK_TIME_PATTERN.test(quiet.end)
      ? { start: quiet.start, end: quiet.end }
      : null;
  return {
    id: value.id,
    kind: value.kind,
    name: text(value.name, NOTIFICATION_LIMITS.name) ?? '',
    enabled: value.enabled,
    entities: value.entities
      .filter((entry): entry is string => typeof entry === 'string' && ENTITY_ID_PATTERN.test(entry))
      .slice(0, NOTIFICATION_LIMITS.entities),
    minutes,
    mode: value.mode === 'away' || value.mode === 'duration' ? value.mode : null,
    threshold: wholeOrNull(value.threshold),
    state: text(value.state, NOTIFICATION_LIMITS.state),
    action: (CUSTOM_ACTION_VERBS as readonly unknown[]).includes(value.action) ? (value.action as CustomActionVerb) : null,
    quietHours,
    repeatMinutes: wholeOrNull(value.repeat_minutes),
    recipients: value.recipients
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.slice(0, 200))
      .slice(0, NOTIFICATION_LIMITS.recipients),
  };
}

/** The answer of casaui/notifications/summary. */
export function parseNotificationsSummary(value: unknown): NotificationRuleOverview[] | null {
  if (!isRecord(value) || !Array.isArray(value.rules)) return null;
  return value.rules
    .slice(0, NOTIFICATION_LIMITS.rules)
    .map(parseOverview)
    .filter((rule): rule is NotificationRuleOverview => rule !== null);
}
