import { parseActionIds, parseActions, parseConsumableIds, parseConsumables, parseStatusLine } from './profileValidation';
import type { ApplianceAction, Consumable, StatusLine } from './profileTypes';

/**
 * What the household changed about one appliance, over its profile: the kind
 * it is said to be, how its page shows its entities (another name, left off
 * the page, pinned on top, moved to another group) and its actions (the
 * kind's ones it leaves out, and its own), and the line under its name when it
 * has one of its own. Stored per device id in the shared
 * appliance settings; nothing here touches Home Assistant.
 */

export type EntityGroup = 'control' | 'config' | 'diagnostic';

export type DeviceEdits = {
  // The profile the device is, whatever it looks like.
  profile?: string;
  // By entity id: the name shown on the page.
  names?: Record<string, string>;
  // Entity ids left off the page (still in Home Assistant, and still read by the card).
  hidden?: string[];
  // Entity ids shown first, in this order.
  pinned?: string[];
  // By entity id: the group of plain rows it is listed in.
  groups?: Record<string, EntityGroup>;
  // The ids of the kind's actions this device leaves out.
  hiddenActions?: string[];
  // Actions of this device alone, on one of its entities or on a script,
  // a scene or a button of the house.
  actions?: ApplianceAction[];
  // Its own line under its name, in place of its kind's: from the kind's
  // parts or from its own entities.
  status?: StatusLine;
  // The ids of the kind's consumables this device leaves out.
  hiddenConsumables?: string[];
  // Consumables of this device alone (by time, or on one of its entities).
  consumables?: Consumable[];
};

const PROFILE_ID = /^[a-z][a-z0-9_]{0,39}$/;
const ENTITY_ID = /^[a-z][a-z0-9_]{0,39}\.[a-z0-9_]{1,200}$/;
const GROUPS: readonly EntityGroup[] = ['control', 'config', 'diagnostic'];
const MAX_ENTITIES = 200;
const MAX_NAME = 80;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function entityIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && ENTITY_ID.test(id)))].slice(0, MAX_ENTITIES);
}

function byEntity<T>(value: unknown, read: (entry: unknown) => T | undefined): Record<string, T> {
  // No prototype: the keys come from stored data.
  const result: Record<string, T> = Object.create(null) as Record<string, T>;
  if (!isRecord(value)) return result;
  Object.entries(value)
    .slice(0, MAX_ENTITIES)
    .forEach(([entityId, entry]) => {
      const read_ = ENTITY_ID.test(entityId) ? read(entry) : undefined;
      if (read_ !== undefined) result[entityId] = read_;
    });
  return result;
}

/** One device's edits as stored, checked part by part; null when nothing of it holds. */
export function parseDeviceEdits(value: unknown): DeviceEdits | null {
  if (!isRecord(value)) return null;
  const edits: DeviceEdits = {};
  if (typeof value.profile === 'string' && PROFILE_ID.test(value.profile)) edits.profile = value.profile;
  const names = byEntity(value.names, (entry) => (typeof entry === 'string' && entry.trim() && entry.length <= MAX_NAME ? entry.trim() : undefined));
  if (Object.keys(names).length > 0) edits.names = { ...names };
  const hidden = entityIds(value.hidden);
  if (hidden.length > 0) edits.hidden = hidden;
  // An entity is either on top or off the page.
  const pinned = entityIds(value.pinned).filter((id) => !hidden.includes(id));
  if (pinned.length > 0) edits.pinned = pinned;
  const groups = byEntity(value.groups, (entry) => (GROUPS.includes(entry as EntityGroup) ? (entry as EntityGroup) : undefined));
  if (Object.keys(groups).length > 0) edits.groups = { ...groups };
  const hiddenActions = parseActionIds(value.hiddenActions);
  if (hiddenActions.length > 0) edits.hiddenActions = hiddenActions;
  const actions = parseActions(value.actions, 'entity');
  if (actions && actions.length > 0) edits.actions = actions;
  const status = parseStatusLine(value.status, 'device');
  if (status) edits.status = status;
  const hiddenConsumables = parseConsumableIds(value.hiddenConsumables);
  if (hiddenConsumables.length > 0) edits.hiddenConsumables = hiddenConsumables;
  const consumables = parseConsumables(value.consumables, 'device');
  if (consumables && consumables.length > 0) edits.consumables = consumables;
  return Object.keys(edits).length > 0 ? edits : null;
}

/** Whether the page of the device was changed (its kind apart). */
export function hasPageEdits(edits: DeviceEdits | undefined) {
  return Boolean(edits && (edits.names || edits.hidden || edits.pinned || edits.groups || edits.hiddenActions || edits.actions || edits.status || edits.hiddenConsumables || edits.consumables));
}

type EditableEntity = { entityId: string; label: string; category: 'config' | 'diagnostic' | null };

export type EditedEntity<T extends EditableEntity> = T & {
  // As it was before the household's changes, for the editor.
  defaultLabel: string;
  defaultCategory: T['category'];
  // Left off the page by the household.
  pageHidden: boolean;
};

const categoryOf = (group: EntityGroup) => (group === 'control' ? null : group);

/** The device's entities as its page shows them, and the pinned ones in their order. */
export function applyDeviceEdits<T extends EditableEntity>(entities: readonly T[], edits: DeviceEdits | undefined) {
  const hidden = new Set(edits?.hidden ?? []);
  const edited: Array<EditedEntity<T>> = entities.map((entity) => {
    const name = edits?.names?.[entity.entityId];
    const group = edits?.groups?.[entity.entityId];
    return {
      ...entity,
      label: name ?? entity.label,
      category: group ? categoryOf(group) : entity.category,
      defaultLabel: entity.label,
      defaultCategory: entity.category,
      pageHidden: hidden.has(entity.entityId),
    };
  });
  const byId = new Map(edited.map((entity) => [entity.entityId, entity] as const));
  const pinned = (edits?.pinned ?? []).flatMap((id) => {
    const entity = byId.get(id);
    return entity && !entity.pageHidden ? [entity] : [];
  });
  return { entities: edited, pinned };
}
