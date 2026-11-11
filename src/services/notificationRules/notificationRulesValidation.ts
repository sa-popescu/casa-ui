// Checks a notification rule and a whole rules document the way the
// integration does, naming the first problem found.
import { isRecord } from '../../utils/values';
import {
  AUTO_ENTITY_KINDS,
  CLOCK_TIME_PATTERN,
  CUSTOM_ACTION_VERBS,
  DEVICE_RECIPIENT_PATTERN,
  ENTITY_ID_PATTERN,
  KIND_DOMAINS,
  LEFT_ON_MINUTES_BOUNDS,
  MINUTES_BOUNDS,
  NOTIFICATIONS_SCHEMA,
  NOTIFICATIONS_VERSION,
  NOTIFICATION_LIMITS,
  NOTIFICATION_RULE_KINDS,
  PERSON_RECIPIENT_PATTERN,
  REPEAT_BOUNDS,
  RULE_ID_PATTERN,
  SAFETY_REPEAT_BOUNDS,
  THRESHOLD_BOUNDS,
  VERB_DOMAINS,
  type CustomActionVerb,
  type NotificationRuleKind,
  type NotificationsDocument,
} from './notificationRulesDocument';

// eslint-disable-next-line no-control-regex -- one line of plain text, like the integration checks
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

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
