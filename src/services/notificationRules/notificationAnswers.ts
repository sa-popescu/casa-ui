// The integration's answers to the notification messages, read trusting
// nothing: the stored rules, the snapshot, the write and test answers, the
// history and the members' summary.
import { isRecord } from '../../utils/values';
import {
  CLOCK_TIME_PATTERN,
  CUSTOM_ACTION_VERBS,
  DEVICE_RECIPIENT_PATTERN,
  ENTITY_ID_PATTERN,
  FINGERPRINT_PATTERN,
  NOTIFICATION_LIMITS,
  PERSON_RECIPIENT_PATTERN,
  RULE_ID_PATTERN,
  type CustomActionVerb,
  type LeftOnMode,
  type NotificationRuleKind,
  type NotificationsDocument,
  type QuietHours,
} from './notificationRulesDocument';
import {
  emptyNotificationsDocument,
  isNotificationRuleKind,
  isValidNotificationsDocument,
} from './notificationRulesValidation';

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

// notify: one sent by an automation through the casaui.notify action.
export const NOTIFICATION_HISTORY_EVENTS = ['notification', 'action', 'test', 'notify'] as const;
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
