/**
 * The Events section of the security page: what the alarm, the locks and the
 * perimeter sensors did recently, read from Home Assistant's logbook.
 *
 * The section used to list only the commands this tab had sent, so it was
 * empty every time the page opened. The logbook already holds the real story
 * (a door opened at 14:02, the alarm armed by a person), and reading it goes
 * through the same bounded request the activity view uses (services/haLogbook).
 */

import { getAlarmStateLabelKey, normalizeAlarmState } from '../utils/alarmUtils';
import type { TranslationKey } from '../i18n/translations';
import { LOGBOOK_MAX_ENTITY_IDS, type ActivityEvent } from './haLogbook';
import { resolveSecuritySensorStatus, type SecuritySensorKind } from './securitySensorStatus';

/** Rows the section shows. The window is a day; nobody reads further here. */
export const SECURITY_EVENTS_MAX_ROWS = 20;

export type SecurityEventTone = 'danger' | 'warning' | 'success' | 'neutral';

export type SecurityEventRow = {
  id: string;
  entityId: string;
  timestampMs: number;
  name: string;
  labelKey: TranslationKey;
  tone: SecurityEventTone;
  kind: 'alarm' | 'lock' | 'sensor';
  /** What the sensor is, for its icon; only on sensor rows. */
  sensorKind?: SecuritySensorKind;
  /** Who caused it, when Home Assistant knows: a person or an automation. */
  actorName?: string;
};

type LiveEntity = {
  state?: unknown;
  rawAttributes?: Record<string, unknown> | null;
} | null | undefined;

type LiveStates = Record<string, LiveEntity>;

/**
 * The entities the logbook is asked about, most important first, so the cap
 * Home Assistant is protected by drops sensors before it drops the alarm.
 */
export function selectSecurityEventEntityIds({
  alarmEntityId,
  lockEntityIds,
  sensorEntityIds,
}: {
  alarmEntityId?: string | null;
  lockEntityIds: readonly string[];
  sensorEntityIds: readonly string[];
}): string[] {
  const ordered = [alarmEntityId ?? '', ...lockEntityIds, ...sensorEntityIds]
    .map((entityId) => entityId.trim())
    .filter((entityId) => entityId.length > 0);
  return [...new Set(ordered)].slice(0, LOGBOOK_MAX_ENTITY_IDS);
}

const LOCK_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  locked: 'security.lockState.locked',
  unlocked: 'security.lockState.unlocked',
  locking: 'security.lockState.locking',
  unlocking: 'security.lockState.unlocking',
  jammed: 'security.lockState.jammed',
  open: 'security.lockState.open',
  opening: 'security.lockState.opening',
};

const LOCK_TONES: Readonly<Record<string, SecurityEventTone>> = {
  locked: 'success',
  unlocked: 'warning',
  open: 'warning',
  jammed: 'danger',
};

function isUnavailableState(state: string): boolean {
  return state === 'unavailable' || state === 'unknown';
}

function readFriendlyName(entityId: string, entity: LiveEntity): string {
  const friendlyName = entity?.rawAttributes?.friendly_name;
  if (typeof friendlyName === 'string' && friendlyName.trim()) return friendlyName.trim();
  return (entityId.split('.').pop() ?? entityId)
    .split('_')
    .map((word) => (word ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word))
    .join(' ');
}

/**
 * The logbook names a person only by user id. The person entity carries the
 * same id in its `user_id` attribute, so the name comes from the state map
 * without another request.
 */
function resolvePersonName(userId: string, states: LiveStates): string | undefined {
  for (const [entityId, entity] of Object.entries(states)) {
    if (!entityId.startsWith('person.')) continue;
    if (entity?.rawAttributes?.user_id === userId) return readFriendlyName(entityId, entity);
  }
  return undefined;
}

function resolveActorName(event: ActivityEvent, states: LiveStates): string | undefined {
  const actor = event.actor;
  if (!actor) return undefined;
  if (actor.kind === 'user') return resolvePersonName(actor.userId, states);
  if (actor.kind === 'automation') return actor.name;
  return undefined;
}

function describeAlarm(state: string): { labelKey: TranslationKey; tone: SecurityEventTone } {
  const normalized = normalizeAlarmState(state);
  const labelKey = getAlarmStateLabelKey(normalized);
  if (normalized === 'triggered') return { labelKey, tone: 'danger' };
  if (normalized === 'pending' || normalized === 'arming' || normalized === 'disarming') return { labelKey, tone: 'warning' };
  if (normalized.startsWith('armed_')) return { labelKey, tone: 'success' };
  return { labelKey, tone: 'neutral' };
}

function describeLock(state: string): { labelKey: TranslationKey; tone: SecurityEventTone } | null {
  if (isUnavailableState(state)) return { labelKey: 'security.sensors.unavailable', tone: 'neutral' };
  const labelKey = LOCK_LABEL_KEYS[state];
  if (!labelKey) return null;
  return { labelKey, tone: LOCK_TONES[state] ?? 'neutral' };
}

/**
 * Turns logbook rows into what the section renders, newest first. Rows for
 * other entities, and rows that are not a state change, are left out; a sensor
 * reading is labelled by its device class exactly like the sensor list.
 */
export function buildSecurityEventRows(
  events: readonly ActivityEvent[],
  {
    entityIds,
    states,
    maxRows = SECURITY_EVENTS_MAX_ROWS,
  }: { entityIds: readonly string[]; states: LiveStates; maxRows?: number },
): SecurityEventRow[] {
  const wanted = new Set(entityIds);
  const rows: SecurityEventRow[] = [];
  for (const event of events) {
    if (rows.length >= maxRows) break;
    const entityId = event.entityId;
    const state = event.state?.trim().toLowerCase();
    if (!entityId || !state || !wanted.has(entityId)) continue;
    const entity = states[entityId];
    const domain = entityId.split('.')[0];

    let description: { labelKey: TranslationKey; tone: SecurityEventTone } | null;
    let kind: SecurityEventRow['kind'];
    let sensorKind: SecuritySensorKind | undefined;
    if (domain === 'alarm_control_panel') {
      kind = 'alarm';
      description = describeAlarm(state);
    } else if (domain === 'lock') {
      kind = 'lock';
      description = describeLock(state);
    } else {
      kind = 'sensor';
      const status = resolveSecuritySensorStatus(entityId, { state, rawAttributes: entity?.rawAttributes });
      description = { labelKey: status.labelKey, tone: status.tone };
      sensorKind = status.kind;
    }
    if (!description) continue;

    rows.push({
      id: event.id,
      entityId,
      timestampMs: event.timestampMs,
      name: readFriendlyName(entityId, entity),
      labelKey: description.labelKey,
      tone: description.tone,
      kind,
      sensorKind,
      actorName: resolveActorName(event, states),
    });
  }
  return rows;
}
