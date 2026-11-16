/**
 * The actions on an appliance's page, without React: which ones a device has
 * (its kind's, less those it leaves out, and its own), what each may call,
 * what Home Assistant says the service takes, and the call itself.
 *
 * What an action may call is decided here and nowhere else: the panel bridge
 * lets any well formed service through, and Home Assistant's permissions stay
 * the authority over who may call what. An action is checked when the page
 * draws it and again when it is pressed, against the services Home Assistant
 * lists at that moment.
 */
import { isDashboardRestartService, isDashboardSystemMaintenanceService } from '../../../security/dashboardAccess';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import type { ActionData, ApplianceAction } from '../profiles/profileTypes';

/** Home Assistant's services as get_services answers: by domain, by service, its description. */
export type HaServices = Record<string, Record<string, unknown>>;

// Never called from an action: a lock and the alarm have their own codes and
// confirmations, the rest change the whole installation or write files.
const REFUSED_DOMAINS = new Set([
  'lock',
  'alarm_control_panel',
  'update',
  'camera',
  'homeassistant',
  'hassio',
  'backup',
  'recorder',
  'logger',
  'system_log',
  'shell_command',
  'python_script',
  'pyscript',
]);

/** What an action of one device may call in the house besides its own entities, and the one service each takes. */
export const HOUSE_TARGET_SERVICES: ReadonlyMap<string, string> = new Map([
  ['script', 'turn_on'],
  ['scene', 'turn_on'],
  ['button', 'press'],
  ['input_button', 'press'],
]);

// Always asked before it is sent: a cover may be a garage door.
const ALWAYS_CONFIRM = new Set(['cover']);

// Fields that name a target; an action's target is its own.
const TARGET_KEYS = new Set(['entity_id', 'device_id', 'area_id', 'floor_id', 'label_id', 'target', 'variables']);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export const domainOf = (entityId: string) => entityId.split('.', 1)[0] ?? '';

export function isActionServiceAllowed(domain: string, service: string) {
  return !REFUSED_DOMAINS.has(domain) && !isDashboardRestartService(domain, service) && !isDashboardSystemMaintenanceService(domain, service);
}

/** Whether an action may call this entity: any allowed service of the device's own, the one service of a house target. */
export function isActionTargetAllowed(service: string, entityId: string, ownEntity: boolean) {
  const domain = domainOf(entityId);
  if (!isActionServiceAllowed(domain, service)) return false;
  return ownEntity || HOUSE_TARGET_SERVICES.get(domain) === service;
}

// ── What Home Assistant says a service takes ────────────────────────────────

/** How a field is filled in; what Casa UI cannot fill in (a time, a colour) is 'unsupported'. */
export type FieldInput =
  | { kind: 'number'; min?: number; max?: number; step?: number }
  | { kind: 'boolean' }
  | { kind: 'choice'; options: string[] }
  | { kind: 'text' }
  | { kind: 'unsupported'; selector: string };

export type ServiceField = { key: string; required: boolean; name?: string; description?: string; input: FieldInput };

function describeService(services: HaServices | null | undefined, domain: string, service: string) {
  const domainEntry = services && Object.hasOwn(services, domain) ? services[domain] : undefined;
  const entry = isRecord(domainEntry) && Object.hasOwn(domainEntry, service) ? domainEntry[service] : undefined;
  return isRecord(entry) ? entry : null;
}

export function hasService(services: HaServices | null | undefined, domain: string, service: string) {
  return describeService(services, domain, service) !== null;
}

/** The services of a domain an action may call, in name order. */
export function servicesOf(services: HaServices | null | undefined, domain: string): string[] {
  const entries = services && Object.hasOwn(services, domain) ? services[domain] : undefined;
  if (!isRecord(entries)) return [];
  return Object.keys(entries).filter((service) => isActionServiceAllowed(domain, service)).sort();
}

function inputOf(selector: unknown): FieldInput {
  if (!isRecord(selector) || Object.keys(selector).length === 0) return { kind: 'text' };
  const kind = Object.keys(selector)[0]!;
  const options = isRecord(selector[kind]) ? (selector[kind] as Record<string, unknown>) : {};
  // A list of values is not a fixed value Casa UI can write.
  if (options.multiple === true) return { kind: 'unsupported', selector: kind };
  if (kind === 'number') return { kind: 'number', min: finite(options.min), max: finite(options.max), step: finite(options.step) };
  if (kind === 'boolean') return { kind: 'boolean' };
  if (kind === 'text') return { kind: 'text' };
  if (kind === 'select') {
    const raw = Array.isArray(options.options) ? options.options : [];
    const values = raw.flatMap((option) => (typeof option === 'string' ? [option] : isRecord(option) && typeof option.value === 'string' ? [option.value] : []));
    return values.length > 0 ? { kind: 'choice', options: values } : { kind: 'unsupported', selector: kind };
  }
  return { kind: 'unsupported', selector: kind };
}

/**
 * What the target itself tells about a field: a number entity's limits, a
 * select's options. Home Assistant describes these fields as free text.
 */
function refineForTarget(domain: string, service: string, key: string, input: FieldInput, state: HaEntityState | undefined): FieldInput {
  const attributes = state?.rawAttributes;
  if ((domain === 'number' || domain === 'input_number') && service === 'set_value' && key === 'value') {
    return { kind: 'number', min: finite(attributes?.min), max: finite(attributes?.max), step: finite(attributes?.step) };
  }
  if ((domain === 'select' || domain === 'input_select') && service === 'select_option' && key === 'option') {
    const options = Array.isArray(attributes?.options) ? attributes.options.filter((option): option is string => typeof option === 'string') : [];
    if (options.length > 0) return { kind: 'choice', options };
  }
  return input;
}

/**
 * The fields of a service, sections opened up, with the target's own limits
 * where it has them; null when Home Assistant has no such service.
 */
export function serviceFields(services: HaServices | null | undefined, domain: string, service: string, state?: HaEntityState): ServiceField[] | null {
  const description = describeService(services, domain, service);
  if (!description) return null;
  const fields: ServiceField[] = [];
  const read = (entries: unknown) => {
    if (!isRecord(entries)) return;
    Object.entries(entries).forEach(([key, entry]) => {
      if (!isRecord(entry) || TARGET_KEYS.has(key)) return;
      // A section ("Advanced options") holds fields of its own.
      if (isRecord(entry.fields) && entry.selector === undefined) {
        read(entry.fields);
        return;
      }
      fields.push({
        key,
        required: entry.required === true,
        name: text(entry.name),
        description: text(entry.description),
        input: refineForTarget(domain, service, key, inputOf(entry.selector), state),
      });
    });
  };
  read(description.fields);
  return fields;
}

/** Whose fields an action's data must fit: a script's own, when the action starts it. */
export function fieldsSourceOf(entityId: string, service: string) {
  const domain = domainOf(entityId);
  if (domain === 'script' && service === 'turn_on') return { domain, service: entityId.slice('script.'.length) };
  return { domain, service };
}

export type DataProblem = { key: string; problem: 'unknown' | 'missing' | 'invalid' | 'unsupported' };

function valueFits(input: FieldInput, value: string | number | boolean) {
  switch (input.kind) {
    case 'number':
      return typeof value === 'number' && (input.min === undefined || value >= input.min) && (input.max === undefined || value <= input.max);
    case 'boolean':
      return typeof value === 'boolean';
    case 'choice':
      return typeof value === 'string' && input.options.includes(value);
    case 'text':
      return typeof value === 'string' || typeof value === 'number';
    case 'unsupported':
      return false;
  }
}

/** The first thing wrong with an action's data for these fields, or null when it fits. */
export function checkActionData(fields: readonly ServiceField[], data: ActionData | undefined): DataProblem | null {
  const byKey = new Map(fields.map((field) => [field.key, field] as const));
  for (const [key, value] of Object.entries(data ?? {})) {
    const field = byKey.get(key);
    if (!field) return { key, problem: 'unknown' };
    if (!valueFits(field.input, value)) return { key, problem: field.input.kind === 'unsupported' ? 'unsupported' : 'invalid' };
  }
  const missing = fields.find((field) => field.required && data?.[field.key] === undefined);
  return missing ? { key: missing.key, problem: missing.input.kind === 'unsupported' ? 'unsupported' : 'missing' } : null;
}

// ── One appliance's actions ─────────────────────────────────────────────────

export type ResolvedAction = {
  action: ApplianceAction;
  // The kind's (a device may leave it out) or this device's own.
  source: 'kind' | 'device';
  // What it calls.
  entityId: string;
};

/**
 * The actions an appliance shows, in order: its kind's, on the first entity
 * of their part, less the ones it leaves out, then its own. One whose target
 * is not there, or may not be called, is left out.
 */
export function resolveActions({
  kindActions,
  slots,
  deviceEntityIds,
  hiddenActions,
  deviceActions,
}: {
  kindActions: readonly ApplianceAction[] | undefined;
  slots: Readonly<Record<string, readonly { entityId: string }[]>>;
  deviceEntityIds: ReadonlySet<string>;
  hiddenActions?: readonly string[];
  deviceActions?: readonly ApplianceAction[];
}): ResolvedAction[] {
  const hidden = new Set(hiddenActions ?? []);
  const fromKind = (kindActions ?? []).flatMap((action): ResolvedAction[] => {
    if (hidden.has(action.id) || !('slot' in action.target)) return [];
    const entityId = slots[action.target.slot]?.[0]?.entityId;
    return entityId && isActionTargetAllowed(action.service, entityId, true) ? [{ action, source: 'kind', entityId }] : [];
  });
  const own = (deviceActions ?? []).flatMap((action): ResolvedAction[] => {
    if (!('entity' in action.target)) return [];
    const entityId = action.target.entity;
    return isActionTargetAllowed(action.service, entityId, deviceEntityIds.has(entityId)) ? [{ action, source: 'device', entityId }] : [];
  });
  return [...fromKind, ...own];
}

export type ActionCheck = { ok: true } | { ok: false; reason: 'checking' | 'targetMissing' | 'unavailable' | 'serviceMissing' | 'dataChanged' };

/** Whether an action can be sent now, and why not. */
export function checkAction(resolved: ResolvedAction, services: HaServices | null | undefined, states: HaEntityStateMap): ActionCheck {
  const state = states[resolved.entityId];
  if (!state) return { ok: false, reason: 'targetMissing' };
  if (state.state === 'unavailable') return { ok: false, reason: 'unavailable' };
  // Until Home Assistant has listed its services there is nothing to check against.
  if (!services) return { ok: false, reason: 'checking' };
  const domain = domainOf(resolved.entityId);
  if (!hasService(services, domain, resolved.action.service)) return { ok: false, reason: 'serviceMissing' };
  const source = fieldsSourceOf(resolved.entityId, resolved.action.service);
  const fields = serviceFields(services, source.domain, source.service, state);
  if (!fields) return { ok: false, reason: 'serviceMissing' };
  return checkActionData(fields, resolved.action.data) ? { ok: false, reason: 'dataChanged' } : { ok: true };
}

/** The service call an action makes: its data, its target, and a script's fields as its variables. */
export function actionCall(resolved: ResolvedAction): { domain: string; service: string; data: Record<string, unknown> } {
  const domain = domainOf(resolved.entityId);
  const { service } = resolved.action;
  const data = { ...resolved.action.data };
  if (domain === 'script' && service === 'turn_on') {
    return { domain, service, data: { entity_id: resolved.entityId, ...(Object.keys(data).length > 0 ? { variables: data } : {}) } };
  }
  return { domain, service, data: { ...data, entity_id: resolved.entityId } };
}

export function needsConfirmation(resolved: ResolvedAction) {
  return resolved.action.confirm === true || ALWAYS_CONFIRM.has(domainOf(resolved.entityId));
}

export function mayPress(action: ApplianceAction, isAdmin: boolean) {
  return action.who !== 'admins' || isAdmin;
}

/** An id none of these actions has. */
export function newActionId(actions: readonly ApplianceAction[]) {
  const taken = new Set(actions.map((action) => action.id));
  let number = actions.length + 1;
  while (taken.has(`a${number}`)) number += 1;
  return `a${number}`;
}
