import { SUPPORTED_LOCALES } from '../../../i18n/I18nProvider';
import { BUILT_IN_WORD_KEYS } from '../status/builtInLines';
import { compilePattern } from './compileProfile';
import { ICON_NAMES, STATUS_PRESET_NAMES, isBlockType } from './profileCatalogue';
import type {
  ActionData,
  ActionTarget,
  ActiveRule,
  ApplianceAction,
  ApplianceProfile,
  BlockSpec,
  Consumable,
  ConsumableUnit,
  DeviceCondition,
  EntityCategoryName,
  EntitySelector,
  ProfileMatch,
  ProfileText,
  QuickAction,
  SlotSpec,
  StatusLine,
  StatusPart,
  StatusShow,
  StatusSource,
  StatusStep,
  StatusValue,
} from './profileTypes';

/**
 * Checks for profiles read from the shared configuration, part by part. A
 * part that does not check out is dropped (and a built-in profile keeps its
 * own), so a bad edit never breaks a page. Lists and texts are capped, and
 * patterns must compile and stay short.
 */

export const PROFILE_ID = /^[a-z][a-z0-9_]{0,39}$/;
const SLOT_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const DOMAIN = /^[a-z][a-z0-9_]{0,39}$/;
const SERVICE = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_LIST = 30;
const MAX_SLOTS = 40;
const MAX_TEXT = 80;
const CATEGORIES: readonly EntityCategoryName[] = ['none', 'config', 'diagnostic'];

type Record_ = Record<string, unknown>;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);

function list<T>(value: unknown, item: (entry: unknown) => T | null, max = MAX_LIST): T[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
  const items = value.map(item);
  return items.every((entry) => entry !== null) ? (items as T[]) : null;
}

const word = (pattern: RegExp) => (value: unknown) => (typeof value === 'string' && pattern.test(value) ? value : null);

const pattern = (value: unknown) => (typeof value === 'string' && compilePattern(value) !== null ? value : null);

export function parseProfileText(value: unknown): ProfileText | null {
  // Keys of Casa UI's catalogues are for the built-in profiles, in code.
  if (!isRecord(value) || !isRecord(value.text)) return null;
  const text: Partial<Record<(typeof SUPPORTED_LOCALES)[number], string>> = {};
  SUPPORTED_LOCALES.forEach((locale) => {
    const entry = (value.text as Record_)[locale];
    if (typeof entry === 'string' && entry.trim() && entry.length <= MAX_TEXT) text[locale] = entry.trim();
  });
  return Object.keys(text).length > 0 ? { text } : null;
}

export function parseSelector(value: unknown): EntitySelector | null {
  if (!isRecord(value)) return null;
  const selector: EntitySelector = {};
  if (value.domain !== undefined) {
    const domains = list(value.domain, word(DOMAIN));
    if (!domains) return null;
    selector.domain = domains;
  }
  if (value.deviceClass !== undefined) {
    const classes = list(value.deviceClass, word(DOMAIN));
    if (!classes) return null;
    selector.deviceClass = classes;
  }
  if (value.category !== undefined) {
    const categories = list(value.category, (entry) => (CATEGORIES.includes(entry as EntityCategoryName) ? (entry as EntityCategoryName) : null));
    if (!categories) return null;
    selector.category = categories;
  }
  if (value.name !== undefined) {
    const name = pattern(value.name);
    if (name === null) return null;
    selector.name = name;
  }
  // A selector that names nothing would take every entity.
  return Object.keys(selector).length > 0 ? selector : null;
}

export function parseCondition(value: unknown): DeviceCondition | null {
  if (!isRecord(value)) return null;
  if (value.entity !== undefined) {
    const entity = parseSelector(value.entity);
    if (!entity) return null;
    return value.includeHidden === true ? { entity, includeHidden: true } : { entity };
  }
  if (value.text !== undefined) {
    const text = pattern(value.text);
    return text === null ? null : { text };
  }
  if (value.platform !== undefined) {
    const platforms = list(value.platform, word(DOMAIN));
    return platforms ? { platform: platforms } : null;
  }
  return null;
}

const finiteNumber = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;

export function parseMatch(value: unknown): ProfileMatch | null {
  if (!isRecord(value)) return null;
  const require = list(value.require, (group) => list(group, parseCondition), 10);
  const base = finiteNumber(value.base, -10_000, 10_000);
  if (!require || base === null) return null;
  const match: ProfileMatch = { require, base };
  if (value.signals !== undefined) {
    const signals = list(value.signals, (signal) => {
      if (!isRecord(signal)) return null;
      const when = parseCondition(signal.when);
      const weight = finiteNumber(signal.weight, -10_000, 10_000);
      return when && weight !== null ? { when, weight } : null;
    });
    if (!signals) return null;
    match.signals = signals;
  }
  if (value.exclude !== undefined) {
    const exclude = list(value.exclude, parseCondition);
    if (!exclude) return null;
    match.exclude = exclude;
  }
  return match;
}

export function parseSlot(value: unknown): SlotSpec | null {
  if (!isRecord(value)) return null;
  const find = list(value.find, parseSelector, 10);
  if (!find) return null;
  const slot: SlotSpec = { find };
  if (value.pick === 'one' || value.pick === 'all') slot.pick = value.pick;
  if (value.visible === 'any' || value.visible === 'prefer' || value.visible === 'only') slot.visible = value.visible;
  return slot;
}

export function parseSlots(value: unknown): Record<string, SlotSpec> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_SLOTS) return null;
  const slots: Record<string, SlotSpec> = {};
  for (const [name, spec] of entries) {
    const slot = SLOT_NAME.test(name) ? parseSlot(spec) : null;
    if (!slot) return null;
    slots[name] = slot;
  }
  return slots;
}

export function parseActive(value: unknown): ActiveRule | null {
  if (!isRecord(value) || typeof value.slot !== 'string' || !SLOT_NAME.test(value.slot)) return null;
  const state = (entry: unknown) => (typeof entry === 'string' && entry.length <= 64 ? entry : null);
  const is = value.is === undefined ? undefined : list(value.is, state);
  const isNot = value.isNot === undefined ? undefined : list(value.isNot, state);
  if (is === null || isNot === null || (!is && !isNot)) return null;
  return { slot: value.slot, ...(is ? { is } : {}), ...(isNot ? { isNot } : {}) };
}

export function parseQuick(value: unknown): QuickAction | null {
  if (!isRecord(value) || typeof value.slot !== 'string' || !SLOT_NAME.test(value.slot)) return null;
  if (typeof value.service !== 'string' || !SERVICE.test(value.service)) return null;
  const label = parseProfileText(value.label);
  if (!label) return null;
  const quick: QuickAction = { slot: value.slot, service: value.service, label };
  if (value.data !== undefined) {
    if (!isRecord(value.data)) return null;
    const entries = Object.entries(value.data);
    const plain = (entry: unknown) => typeof entry === 'boolean' || (typeof entry === 'string' && entry.length <= 200) || finiteNumber(entry, -1e9, 1e9) !== null;
    // The entity comes from the slot, never from the data.
    if (entries.length > 10 || !entries.every(([key, entry]) => SLOT_NAME.test(key) && key !== 'entity_id' && plain(entry))) return null;
    quick.data = value.data as QuickAction['data'];
  }
  return quick;
}

const ACTION_ID = /^[a-z0-9_]{1,24}$/;
const ENTITY_ID = /^[a-z][a-z0-9_]{0,39}\.[a-z0-9_]{1,200}$/;
const FIELD_NAME = /^[a-z][a-z0-9_]{0,63}$/;
// Never in an action's data: the target is the action's own, and Home
// Assistant would read any of these as another one.
const TARGET_FIELDS = new Set(['entity_id', 'device_id', 'area_id', 'floor_id', 'label_id', 'target', 'variables']);
const MAX_ACTIONS = 12;
const MAX_ACTION_DATA = 20;

/** An action's fixed data: plain values only, no target. */
export function parseActionData(value: unknown): ActionData | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  const plain = (entry: unknown) => typeof entry === 'boolean' || (typeof entry === 'string' && entry.length <= 200) || finiteNumber(entry, -1e9, 1e9) !== null;
  if (entries.length > MAX_ACTION_DATA || !entries.every(([key, entry]) => FIELD_NAME.test(key) && !TARGET_FIELDS.has(key) && plain(entry))) return null;
  return Object.fromEntries(entries) as ActionData;
}

function parseActionTarget(value: unknown, targets: 'slot' | 'entity'): ActionTarget | null {
  if (!isRecord(value) || Object.keys(value).length !== 1) return null;
  if (targets === 'slot') return typeof value.slot === 'string' && SLOT_NAME.test(value.slot) ? { slot: value.slot } : null;
  return typeof value.entity === 'string' && ENTITY_ID.test(value.entity) ? { entity: value.entity } : null;
}

/**
 * One action as stored, or null. A kind's actions call a part of the
 * appliance ('slot'); one device's call an entity ('entity'). Which domains
 * and services may be called is the action model's business, checked when
 * the page draws it and again when it is pressed.
 */
export function parseAction(value: unknown, targets: 'slot' | 'entity'): ApplianceAction | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !ACTION_ID.test(value.id)) return null;
  const label = parseProfileText(value.label);
  const icon = ICON_NAMES.includes(value.icon as (typeof ICON_NAMES)[number]) ? (value.icon as string) : null;
  const target = parseActionTarget(value.target, targets);
  if (!label || !icon || !target || typeof value.service !== 'string' || !SERVICE.test(value.service)) return null;
  const action: ApplianceAction = { id: value.id, label, icon, target, service: value.service };
  if (value.data !== undefined) {
    const data = parseActionData(value.data);
    if (!data) return null;
    if (Object.keys(data).length > 0) action.data = data;
  }
  if (value.who === 'admins') action.who = 'admins';
  if (value.confirm === true) action.confirm = true;
  return action;
}

/** A list of actions: the ones that check out, each id once, in order. */
export function parseActions(value: unknown, targets: 'slot' | 'entity'): ApplianceAction[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  return value
    .slice(0, MAX_ACTIONS)
    .map((entry) => parseAction(entry, targets))
    .filter((action): action is ApplianceAction => {
      if (!action || seen.has(action.id)) return false;
      seen.add(action.id);
      return true;
    });
}

/** Action ids, each once (a device leaving a kind's actions out). */
export function parseActionIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && ACTION_ID.test(id)))].slice(0, MAX_ACTIONS);
}

const ATTRIBUTE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const STATUS_SHOWS: readonly StatusShow[] = ['text', 'raw', 'onOff', 'number', 'time'];
const MAX_STATUS_PARTS = 6;
const MAX_UNIT = 8;

/** A status part's words: the household's own, or one of the catalogue words Casa UI's lines use. */
export function parseStatusWords(value: unknown): ProfileText | null {
  if (isRecord(value) && typeof value.key === 'string') return BUILT_IN_WORD_KEYS.has(value.key) ? ({ key: value.key } as ProfileText) : null;
  return parseProfileText(value);
}

// A kind's line reads its parts; one device's may also read its own entities.
function parseStatusSource(value: unknown, sources: 'slot' | 'device'): StatusSource | null {
  if (!isRecord(value) || Object.keys(value).length !== 1) return null;
  if (typeof value.slot === 'string') return SLOT_NAME.test(value.slot) ? { slot: value.slot } : null;
  return sources === 'device' && typeof value.entity === 'string' && ENTITY_ID.test(value.entity) ? { entity: value.entity } : null;
}

function parseStatusStep(value: unknown): StatusStep | null {
  return value === 'auto' ? 'auto' : finiteNumber(value, 0.001, 1000);
}

/** What a part and the large number share: where they read, which attributes, the unit and the rounding. */
function parseStatusReading(value: Record_, sources: 'slot' | 'device'): StatusValue | null {
  const from = parseStatusSource(value.from, sources);
  if (!from) return null;
  const reading: StatusValue = { from };
  if (value.attributes !== undefined) {
    const attributes = list(value.attributes, word(ATTRIBUTE), 3);
    if (!attributes) return null;
    reading.attributes = attributes;
  }
  if (value.unit !== undefined) {
    if (typeof value.unit !== 'string' || !value.unit.trim() || value.unit.length > MAX_UNIT) return null;
    reading.unit = value.unit.trim();
  }
  if (value.step !== undefined) {
    const step = parseStatusStep(value.step);
    if (step === null) return null;
    reading.step = step;
  }
  return reading;
}

export function parseStatusPart(value: unknown, sources: 'slot' | 'device'): StatusPart | null {
  if (!isRecord(value) || !STATUS_SHOWS.includes(value.show as StatusShow)) return null;
  const reading = parseStatusReading(value, sources);
  if (!reading) return null;
  const part: StatusPart = { ...reading, show: value.show as StatusShow };
  for (const field of ['words', 'offWords'] as const) {
    if (value[field] === undefined) continue;
    const words = parseStatusWords(value[field]);
    if (!words) return null;
    part[field] = words;
  }
  if (value.when === 'on') part.when = 'on';
  else if (value.when !== undefined) {
    if (!isRecord(value.when) || typeof value.when.slot !== 'string' || !SLOT_NAME.test(value.when.slot)) return null;
    part.when = { slot: value.when.slot };
  }
  return part;
}

/**
 * A status line as stored, or null. Its parts that check out are kept, in
 * order (an empty list is a line that says nothing, on purpose); a large
 * number that does not check out is left out.
 */
export function parseStatusLine(value: unknown, sources: 'slot' | 'device'): StatusLine | null {
  if (!isRecord(value) || !Array.isArray(value.parts)) return null;
  const parts = value.parts
    .slice(0, MAX_STATUS_PARTS)
    .map((entry) => parseStatusPart(entry, sources))
    .filter((part): part is StatusPart => part !== null);
  const line: StatusLine = { parts };
  if (isRecord(value.value)) {
    const reading = parseStatusReading(value.value, sources);
    if (reading) line.value = reading;
  }
  return line;
}

// The same ids the integration keeps replacement dates by (consumables.py).
const CONSUMABLE_ID = /^[a-z0-9_]{1,24}$/;
const CONSUMABLE_UNITS: readonly ConsumableUnit[] = ['days', 'weeks', 'months'];
const MAX_CONSUMABLES = 12;

/**
 * One consumable as stored, or null: by time (`every`, with `soonDays`) or
 * from a sensor (`sensor`, with `below`), never both. A kind's sensor is a
 * part of the appliance; one device's may also be one of its entities.
 */
export function parseConsumable(value: unknown, sources: 'slot' | 'device'): Consumable | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !CONSUMABLE_ID.test(value.id)) return null;
  const label = parseProfileText(value.label);
  const icon = ICON_NAMES.includes(value.icon as (typeof ICON_NAMES)[number]) ? (value.icon as string) : null;
  if (!label || !icon) return null;
  const consumable: Consumable = { id: value.id, label, icon };
  if (value.every !== undefined) {
    if (value.sensor !== undefined || value.below !== undefined || !isRecord(value.every)) return null;
    const amount = finiteNumber(value.every.amount, 1, 365);
    const unit = CONSUMABLE_UNITS.includes(value.every.unit as ConsumableUnit) ? (value.every.unit as ConsumableUnit) : null;
    if (amount === null || !Number.isInteger(amount) || !unit) return null;
    consumable.every = { amount, unit };
    if (value.soonDays !== undefined) {
      const soonDays = finiteNumber(value.soonDays, 0, 365);
      if (soonDays === null || !Number.isInteger(soonDays)) return null;
      consumable.soonDays = soonDays;
    }
    return consumable;
  }
  if (value.soonDays !== undefined) return null;
  const sensor = parseStatusSource(value.sensor, sources);
  if (!sensor) return null;
  consumable.sensor = sensor;
  if (value.below !== undefined) {
    const below = finiteNumber(value.below, -1e6, 1e6);
    if (below === null) return null;
    consumable.below = below;
  }
  return consumable;
}

/** A list of consumables: the ones that check out, each id once, in order. */
export function parseConsumables(value: unknown, sources: 'slot' | 'device'): Consumable[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  return value
    .slice(0, MAX_CONSUMABLES)
    .map((entry) => parseConsumable(entry, sources))
    .filter((consumable): consumable is Consumable => {
      if (!consumable || seen.has(consumable.id)) return false;
      seen.add(consumable.id);
      return true;
    });
}

/** Consumable ids, each once (a device leaving a kind's consumables out). */
export function parseConsumableIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && CONSUMABLE_ID.test(id)))].slice(0, MAX_CONSUMABLES);
}

/** A profile's `status`: the name of one of Casa UI's lines, or a line of the household's own. */
function parseProfileStatus(value: unknown): string | StatusLine | null {
  if (typeof value === 'string') return STATUS_PRESET_NAMES.includes(value as (typeof STATUS_PRESET_NAMES)[number]) ? value : null;
  return parseStatusLine(value, 'slot');
}

export function parseBlocks(value: unknown): BlockSpec[] | null {
  if (Array.isArray(value) && value.length === 0) return [];
  return list(value, (entry) => (isRecord(entry) && typeof entry.type === 'string' && isBlockType(entry.type) ? { type: entry.type } : null), 20);
}

type Parsed = Partial<ApplianceProfile>;

const FIELD_PARSERS: Record<string, (value: unknown) => unknown> = {
  name: parseProfileText,
  icon: (value) => (ICON_NAMES.includes(value as (typeof ICON_NAMES)[number]) ? value : null),
  order: (value) => finiteNumber(value, 0, 1000),
  match: parseMatch,
  slots: parseSlots,
  status: parseProfileStatus,
  active: parseActive,
  attention: (value) => list(value, parseSelector),
  quick: parseQuick,
  actions: (value) => parseActions(value, 'slot'),
  consumables: (value) => parseConsumables(value, 'slot'),
  blocks: parseBlocks,
  layout: (value) => (value === 'columns' || value === 'wide' ? value : null),
  universalPlayer: (value) => (typeof value === 'boolean' ? value : null),
  basedOn: (value) => (typeof value === 'string' && /^[0-9a-f]{8}$/.test(value) ? value : null),
};

/** The parts of a stored profile that check out; the rest is left out. */
export function parseProfileFields(value: unknown): Parsed {
  if (!isRecord(value)) return {};
  const parsed: Record_ = {};
  Object.entries(FIELD_PARSERS).forEach(([field, parse]) => {
    if (value[field] === undefined) return;
    const result = parse(value[field]);
    if (result !== null) parsed[field] = result;
  });
  return parsed as Parsed;
}

/** A whole profile of the household's own, or null when a part it cannot do without is missing. */
export function completeProfile(id: string, fields: Parsed): ApplianceProfile | null {
  if (!PROFILE_ID.test(id) || !fields.name || !fields.icon || !fields.match || !fields.slots || !fields.status || !fields.blocks) return null;
  return {
    id,
    name: fields.name,
    icon: fields.icon,
    order: fields.order ?? 95,
    match: fields.match,
    slots: fields.slots,
    status: fields.status,
    blocks: fields.blocks,
    ...(fields.active ? { active: fields.active } : {}),
    ...(fields.attention ? { attention: fields.attention } : {}),
    ...(fields.quick ? { quick: fields.quick } : {}),
    ...(fields.actions && fields.actions.length > 0 ? { actions: fields.actions } : {}),
    ...(fields.consumables && fields.consumables.length > 0 ? { consumables: fields.consumables } : {}),
    ...(fields.layout ? { layout: fields.layout } : {}),
    ...(fields.universalPlayer !== undefined ? { universalPlayer: fields.universalPlayer } : {}),
  };
}
