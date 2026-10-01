import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  AUTO_ENTITY_KINDS,
  KIND_DOMAINS,
  VERB_DOMAINS,
  entityDomain,
  notificationRuleProblem,
  type CustomActionVerb,
  type NotificationRecipients,
  type NotificationRule,
  type NotificationRuleKind,
  type NotificationRuleOverview,
} from '../../../services/notificationRulesProtocol';

/** The templates in the order the "new rule" list offers them. */
export const RULE_TEMPLATES: readonly NotificationRuleKind[] = [
  'left_open',
  'left_on',
  'safety',
  'low_battery',
  'unavailable',
  'custom',
];

const OPENING_DEVICE_CLASSES = new Set(['door', 'window', 'garage_door', 'opening', 'garage', 'gate']);
const SAFETY_DEVICE_CLASSES = new Set(['moisture', 'smoke', 'carbon_monoxide', 'gas', 'safety']);

export type Translate = (key: TranslationKey, parameters?: Record<string, string | number>) => string;

function randomSuffix() {
  const values = new Uint32Array(2);
  globalThis.crypto.getRandomValues(values);
  return Array.from(values, (value) => value.toString(36)).join('').slice(0, 7);
}

/** A new rule id: lower-case letters and digits, not used by another rule. */
export function newRuleId(existing: readonly string[]) {
  for (;;) {
    const id = `r${randomSuffix()}`;
    if (!existing.includes(id)) return id;
  }
}

/**
 * A new rule of one template with sensible defaults. The recipients start as
 * every person who has the companion app; the administrator narrows it down.
 */
export function createRule(
  kind: NotificationRuleKind,
  existingIds: readonly string[],
  recipients: NotificationRecipients,
): NotificationRule {
  const base = {
    id: newRuleId(existingIds),
    name: '',
    enabled: true,
    entities: [] as string[],
    recipients: recipients.people.filter((person) => person.services.length > 0).map((person) => person.id),
    quiet_hours: null,
    repeat_minutes: null,
  };
  switch (kind) {
    case 'left_open':
      return { ...base, kind, minutes: 10 };
    case 'left_on':
      return { ...base, kind, mode: 'away', minutes: 10 };
    case 'unavailable':
      return { ...base, kind, minutes: 30 };
    case 'low_battery':
      return { ...base, kind, minutes: 0, threshold: 20 };
    case 'safety':
      return { ...base, kind, minutes: 0, repeat_minutes: 10 };
    case 'custom':
      return { ...base, kind, minutes: 5, state: '', action: null, message: '' };
  }
}

export type RuleIssue = 'entities' | 'recipients' | 'state' | 'quietHours' | 'action' | 'invalid';

/** What stops a rule from being saved, as hints the editor can translate. */
export function ruleIssues(rule: NotificationRule): RuleIssue[] {
  const issues: RuleIssue[] = [];
  if (rule.entities.length === 0 && !AUTO_ENTITY_KINDS.includes(rule.kind)) issues.push('entities');
  if (rule.recipients.length === 0) issues.push('recipients');
  if (rule.kind === 'custom' && !rule.state.trim()) issues.push('state');
  if (rule.quiet_hours && rule.quiet_hours.start === rule.quiet_hours.end) issues.push('quietHours');
  if (rule.kind === 'custom' && rule.action) {
    const allowed = VERB_DOMAINS[rule.action.verb];
    const targets = rule.action.entity_id ? [rule.action.entity_id] : rule.entities;
    if (targets.some((entityId) => !allowed.includes(entityDomain(entityId)))) issues.push('action');
  }
  if (issues.length === 0 && notificationRuleProblem(rule) !== null) issues.push('invalid');
  return issues;
}

export type EntityCandidate = { id: string; name: string; detail: string };

function attribute(states: HaEntityStateMap, entityId: string, key: string): unknown {
  return states[entityId]?.rawAttributes?.[key];
}

export function entityName(states: HaEntityStateMap, entityId: string) {
  const name = attribute(states, entityId, 'friendly_name');
  return typeof name === 'string' && name.trim() ? name : entityId;
}

function isCandidate(kind: NotificationRuleKind, states: HaEntityStateMap, entityId: string) {
  const domain = entityDomain(entityId);
  const allowed = KIND_DOMAINS[kind];
  if (allowed && !allowed.includes(domain)) return false;
  const deviceClass = attribute(states, entityId, 'device_class');
  switch (kind) {
    case 'left_open':
      return domain === 'cover' || OPENING_DEVICE_CLASSES.has(String(deviceClass));
    case 'low_battery':
      return (
        deviceClass === 'battery' &&
        (domain === 'binary_sensor' || attribute(states, entityId, 'unit_of_measurement') === '%')
      );
    case 'safety':
      return SAFETY_DEVICE_CLASSES.has(String(deviceClass));
    default:
      return true;
  }
}

/**
 * The entities a template can watch, by name. What the rule already watches
 * is always listed, even when it no longer fits (renamed, gone).
 */
export function entityCandidates(
  kind: NotificationRuleKind,
  states: HaEntityStateMap,
  selected: readonly string[] = [],
): EntityCandidate[] {
  const ids = new Set(Object.keys(states).filter((entityId) => isCandidate(kind, states, entityId)));
  selected.forEach((entityId) => ids.add(entityId));
  return [...ids]
    .map((id) => ({ id, name: entityName(states, id), detail: id }))
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

/** The entities a custom button can act on. */
export function actionTargetCandidates(verb: CustomActionVerb, states: HaEntityStateMap): EntityCandidate[] {
  return Object.keys(states)
    .filter((entityId) => VERB_DOMAINS[verb].includes(entityDomain(entityId)))
    .map((id) => ({ id, name: entityName(states, id), detail: id }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** Entities matching a search on the name or the id, accents ignored. */
export function filterCandidates(candidates: EntityCandidate[], query: string) {
  const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const needle = fold(query.trim());
  if (!needle) return candidates;
  return candidates.filter((candidate) => fold(candidate.name).includes(needle) || candidate.id.includes(needle));
}

// ── The choices the editor offers ────────────────────────────────────────────

type MinuteChoicesKey = 'left_open' | 'left_on_away' | 'left_on_duration' | 'unavailable' | 'custom';

const MINUTE_CHOICES: Record<MinuteChoicesKey, readonly number[]> = {
  left_open: [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440],
  left_on_away: [0, 5, 10, 15, 30, 60, 120],
  left_on_duration: [30, 60, 120, 180, 240, 360, 480, 720, 1440, 2880],
  unavailable: [5, 10, 15, 30, 60, 120, 240, 720, 1440],
  custom: [0, 1, 2, 5, 10, 15, 30, 60, 120, 240, 720, 1440],
};

function withCurrent(choices: readonly number[], current: number | null) {
  if (current === null || choices.includes(current)) return [...choices];
  return [...choices, current].sort((left, right) => left - right);
}

/** How long the condition must hold, for templates that wait. Empty: none. */
export function minuteChoices(rule: NotificationRule): number[] {
  if (rule.kind === 'low_battery' || rule.kind === 'safety') return [];
  const key: MinuteChoicesKey = rule.kind === 'left_on' ? `left_on_${rule.mode}` : rule.kind;
  return withCurrent(MINUTE_CHOICES[key], rule.minutes);
}

/** How often to remind while the condition holds; null means once. */
export function repeatChoices(rule: NotificationRule): Array<number | null> {
  if (rule.kind === 'low_battery') return [];
  const choices = rule.kind === 'safety' ? [5, 10, 15, 30, 60] : [15, 30, 60, 120, 240, 720, 1440];
  return [null, ...withCurrent(choices, rule.repeat_minutes)];
}

export function thresholdChoices(current: number) {
  return withCurrent([5, 10, 15, 20, 25, 30, 40, 50], current);
}

export function formatMinutes(t: Translate, minutes: number) {
  if (minutes === 0) return t('settings.notifications.duration.now');
  if (minutes < 60) return t('settings.notifications.duration.minutes', { count: minutes });
  if (minutes % 60 === 0) return t('settings.notifications.duration.hours', { count: minutes / 60 });
  return t('settings.notifications.duration.hoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

export function ruleTitle(t: Translate, rule: NotificationRule) {
  return rule.name.trim() || t(`settings.notifications.kind.${rule.kind}` as TranslationKey);
}

/** One line under the rule's name: what it watches, when, and for whom. */
export function ruleSummary(
  t: Translate,
  rule: NotificationRule,
  states: HaEntityStateMap,
  recipients: NotificationRecipients,
) {
  const parts: string[] = [];
  const [firstEntity] = rule.entities;
  if (firstEntity === undefined) {
    parts.push(t(`settings.notifications.auto.${rule.kind === 'safety' ? 'safety' : 'battery'}` as TranslationKey));
  } else if (rule.entities.length === 1) {
    parts.push(entityName(states, firstEntity));
  } else {
    parts.push(t('settings.notifications.entityCount', { count: rule.entities.length }));
  }
  if (rule.kind === 'left_on' && rule.mode === 'away') parts.push(t('settings.notifications.summary.away'));
  if (rule.kind === 'low_battery') parts.push(t('settings.notifications.summary.threshold', { value: rule.threshold }));
  if (rule.kind === 'custom') parts.push(`= ${rule.state}`);
  if (minuteChoices(rule).length > 0 && rule.minutes > 0) parts.push(formatMinutes(t, rule.minutes));
  const names = rule.recipients.map(
    (id) =>
      recipients.people.find((person) => person.id === id)?.name ??
      recipients.devices.find((device) => device.id === id)?.name ??
      id,
  );
  if (names.length > 0) parts.push(names.join(', '));
  return parts.join(' · ');
}

/** Replaces the rule with the same id, or appends it. */
export function upsertRule(rules: NotificationRule[], rule: NotificationRule) {
  const index = rules.findIndex((current) => current.id === rule.id);
  if (index === -1) return [...rules, rule];
  return rules.map((current) => (current.id === rule.id ? rule : current));
}

export function removeRule(rules: NotificationRule[], id: string) {
  return rules.filter((rule) => rule.id !== id);
}

export function setRuleEnabled(rules: NotificationRule[], id: string, enabled: boolean) {
  return rules.map((rule) => (rule.id === id ? { ...rule, enabled } : rule));
}

/**
 * Changes the template-specific fields when the left_on mode switches, so the
 * minutes stay within the new mode's bounds.
 */
export function switchLeftOnMode(rule: NotificationRule, mode: 'away' | 'duration'): NotificationRule {
  if (rule.kind !== 'left_on' || rule.mode === mode) return rule;
  return { ...rule, mode, minutes: mode === 'away' ? 10 : 120 };
}

function watchedLabel(t: Translate, rule: NotificationRuleOverview, states: HaEntityStateMap) {
  if (rule.entities.length === 0) {
    return t(`settings.notifications.auto.${rule.kind === 'safety' ? 'safety' : 'battery'}` as TranslationKey);
  }
  if (rule.entities.length <= 3) return rule.entities.map((entityId) => entityName(states, entityId)).join(', ');
  return t('settings.notifications.entityCount', { count: rule.entities.length });
}

/**
 * What a rule does, in plain words, for the members' read-only list: the
 * condition first, then its button, quiet hours and reminders.
 */
export function describeRule(t: Translate, rule: NotificationRuleOverview, states: HaEntityStateMap): string[] {
  const what = watchedLabel(t, rule, states);
  const duration = formatMinutes(t, rule.minutes);
  let main: string;
  switch (rule.kind) {
    case 'left_open':
      main = t('settings.notifications.describe.left_open', { what, duration });
      break;
    case 'left_on':
      main =
        rule.mode === 'away'
          ? t('settings.notifications.describe.left_on_away', { what })
          : t('settings.notifications.describe.left_on_duration', { what, duration });
      break;
    case 'unavailable':
      main = t('settings.notifications.describe.unavailable', { what, duration });
      break;
    case 'low_battery':
      main = t('settings.notifications.describe.low_battery', { what, threshold: rule.threshold ?? 0 });
      break;
    case 'safety':
      main = t('settings.notifications.describe.safety', { what });
      break;
    case 'custom':
      main =
        rule.minutes > 0
          ? t('settings.notifications.describe.custom', { what, state: rule.state ?? '', duration })
          : t('settings.notifications.describe.custom_now', { what, state: rule.state ?? '' });
      break;
  }
  const lines = [main];
  if (rule.action) {
    lines.push(
      t('settings.notifications.describe.button', {
        verb: t(`settings.notifications.verb.${rule.action}` as TranslationKey),
      }),
    );
  }
  if (rule.quietHours) lines.push(t('settings.notifications.describe.quietHours', rule.quietHours));
  if (rule.repeatMinutes) {
    lines.push(t('settings.notifications.describe.repeat', { duration: formatMinutes(t, rule.repeatMinutes) }));
  }
  return lines;
}
