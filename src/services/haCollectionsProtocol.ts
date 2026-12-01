import { isRecord } from '../utils/values';

/**
 * Home Assistant's own commands for the helpers, the zones, the people and the
 * general settings, used by Casa UI's Settings › Home Assistant. Home
 * Assistant answers the writes to administrators only; the panel bridge passes
 * them only in exactly these shapes (isValidHaCollectionMessage here, the same
 * table in the parent's isValidHaCollectionMessage in
 * docs/home-assistant-panel-bridge.md): the fields each kind takes, of the
 * right type, nothing else.
 */

type FieldKind =
  | 'name'
  | 'text'
  | 'icon'
  | 'number'
  | 'int'
  | 'intOrNull'
  | 'bool'
  | 'options'
  | 'numberMode'
  | 'textMode'
  | 'duration'
  | 'latitude'
  | 'longitude'
  | 'trackers'
  | 'userId'
  | 'picture';

type CollectionSpec = { required: readonly string[]; fields: Readonly<Record<string, FieldKind>> };

export const HA_COLLECTIONS: Readonly<Record<string, CollectionSpec>> = {
  input_boolean: { required: ['name'], fields: { name: 'name', icon: 'icon', initial: 'bool' } },
  input_button: { required: ['name'], fields: { name: 'name', icon: 'icon' } },
  input_number: {
    required: ['name', 'min', 'max'],
    fields: { name: 'name', icon: 'icon', min: 'number', max: 'number', step: 'number', initial: 'number', unit_of_measurement: 'text', mode: 'numberMode' },
  },
  input_select: { required: ['name', 'options'], fields: { name: 'name', icon: 'icon', options: 'options', initial: 'text' } },
  input_text: {
    required: ['name'],
    fields: { name: 'name', icon: 'icon', min: 'int', max: 'int', initial: 'text', pattern: 'text', unit_of_measurement: 'text', mode: 'textMode' },
  },
  input_datetime: { required: ['name'], fields: { name: 'name', icon: 'icon', has_date: 'bool', has_time: 'bool', initial: 'text' } },
  counter: {
    required: ['name'],
    fields: { name: 'name', icon: 'icon', initial: 'int', minimum: 'intOrNull', maximum: 'intOrNull', step: 'int', restore: 'bool' },
  },
  timer: { required: ['name'], fields: { name: 'name', icon: 'icon', duration: 'duration', restore: 'bool' } },
  zone: {
    required: ['name', 'latitude', 'longitude'],
    fields: { name: 'name', icon: 'icon', latitude: 'latitude', longitude: 'longitude', radius: 'number', passive: 'bool' },
  },
  person: { required: ['name'], fields: { name: 'name', user_id: 'userId', device_trackers: 'trackers', picture: 'picture' } },
};

export const HA_HELPER_COLLECTIONS = [
  'input_boolean',
  'input_button',
  'input_number',
  'input_select',
  'input_text',
  'input_datetime',
  'counter',
  'timer',
] as const;
export type HaHelperCollection = (typeof HA_HELPER_COLLECTIONS)[number];
export type HaCollection = HaHelperCollection | 'zone' | 'person';

export const HA_CORE_CONFIG_TYPE = 'get_config';
export const HA_CORE_UPDATE_TYPE = 'config/core/update';

const CORE_FIELDS: Readonly<Record<string, (value: unknown) => boolean>> = {
  location_name: (value) => isText(value, true),
  latitude: (value) => isNumberIn(value, -90, 90),
  longitude: (value) => isNumberIn(value, -180, 180),
  elevation: (value) => Number.isInteger(value) && Math.abs(value as number) <= 10_000,
  radius: (value) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000,
  unit_system: (value) => value === 'metric' || value === 'us_customary',
  time_zone: (value) => typeof value === 'string' && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(value),
  currency: (value) => typeof value === 'string' && /^[A-Z]{3}$/.test(value),
  country: (value) => typeof value === 'string' && /^[A-Z]{2}$/.test(value),
  language: (value) => typeof value === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(value),
};

const VERBS = ['list', 'create', 'update', 'delete'] as const;

export const HA_COLLECTION_MESSAGE_TYPES: readonly string[] = [
  ...Object.keys(HA_COLLECTIONS).flatMap((collection) => VERBS.map((verb) => `${collection}/${verb}`)),
  HA_CORE_CONFIG_TYPE,
  HA_CORE_UPDATE_TYPE,
];

/** The writes: Home Assistant answers them to administrators only. */
export const HA_COLLECTION_WRITE_TYPES: readonly string[] = [
  ...Object.keys(HA_COLLECTIONS).flatMap((collection) => ['create', 'update', 'delete'].map((verb) => `${collection}/${verb}`)),
  HA_CORE_UPDATE_TYPE,
];

const ITEM_ID = /^[a-z0-9_]{1,128}$/;
const ICON = /^[a-z0-9_-]{1,32}:[a-z0-9-]{1,64}$/;
const DURATION = /^\d{1,3}:[0-5]\d:[0-5]\d$/;
const TRACKER = /^device_tracker\.[a-z0-9_]{1,250}$/;
const USER_ID = /^[a-f0-9]{32}$/;
const PICTURE = /^\/api\/image\/serve\/[a-f0-9]{32}\/512x512$/;

function isText(value: unknown, required = false) {
  // eslint-disable-next-line no-control-regex
  return typeof value === 'string' && value.length <= 255 && (!required || value.trim().length > 0) && !/[\u0000-\u001f\u007f]/.test(value);
}

function isNumberIn(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isFieldValue(kind: FieldKind, value: unknown): boolean {
  switch (kind) {
    case 'name':
      return isText(value, true);
    case 'text':
      return isText(value);
    case 'icon':
      return typeof value === 'string' && ICON.test(value);
    case 'number':
      return isNumberIn(value, -1e12, 1e12);
    case 'int':
      return Number.isInteger(value) && Math.abs(value as number) <= 1e12;
    case 'intOrNull':
      return value === null || (Number.isInteger(value) && Math.abs(value as number) <= 1e12);
    case 'bool':
      return typeof value === 'boolean';
    case 'options':
      return (
        Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= 100 &&
        value.every((option) => isText(option, true)) &&
        new Set(value).size === value.length
      );
    case 'numberMode':
      return value === 'box' || value === 'slider';
    case 'textMode':
      return value === 'text' || value === 'password';
    case 'duration':
      return typeof value === 'string' && DURATION.test(value);
    case 'latitude':
      return isNumberIn(value, -90, 90);
    case 'longitude':
      return isNumberIn(value, -180, 180);
    case 'trackers':
      return (
        Array.isArray(value) &&
        value.length <= 20 &&
        value.every((tracker) => typeof tracker === 'string' && TRACKER.test(tracker)) &&
        new Set(value).size === value.length
      );
    case 'userId':
      return value === null || (typeof value === 'string' && USER_ID.test(value));
    case 'picture':
      return value === null || (typeof value === 'string' && PICTURE.test(value));
    default:
      return false;
  }
}

export function isHaCollectionMessageType(type: unknown): boolean {
  return typeof type === 'string' && HA_COLLECTION_MESSAGE_TYPES.includes(type);
}

/** Exactly the shape Home Assistant documents for each command, with only the known fields. */
export function isValidHaCollectionMessage(message: Record<string, unknown>): boolean {
  const { type } = message;
  if (typeof type !== 'string') return false;
  const keys = Object.keys(message);
  if (type === HA_CORE_CONFIG_TYPE) return keys.length === 1;
  if (type === HA_CORE_UPDATE_TYPE) {
    const fields = keys.filter((key) => key !== 'type');
    return fields.length > 0 && fields.every((key) => Object.hasOwn(CORE_FIELDS, key) && CORE_FIELDS[key]!(message[key]));
  }
  const [collection, verb, ...rest] = type.split('/');
  const spec = collection ? HA_COLLECTIONS[collection] : undefined;
  if (!spec || rest.length > 0) return false;
  const idKey = `${collection}_id`;
  const idOk = typeof message[idKey] === 'string' && ITEM_ID.test(message[idKey] as string);
  const fields = keys.filter((key) => key !== 'type' && key !== idKey);
  const fieldsOk = fields.every((key) => Object.hasOwn(spec.fields, key) && isFieldValue(spec.fields[key]!, message[key]));
  switch (verb) {
    case 'list':
      return keys.length === 1;
    case 'create':
      return !(idKey in message) && fieldsOk && spec.required.every((key) => key in message);
    case 'update':
      return idOk && fieldsOk && fields.length > 0;
    case 'delete':
      return idOk && fields.length === 0;
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

export type HaCollectionItem = { id: string; name: string; icon: string | null; fields: Record<string, unknown> };

/** A collection's list: each item with its id and name, the rest kept as Home Assistant sent it. */
export function parseHaCollectionList(value: unknown): HaCollectionItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: HaCollectionItem[] = [];
  for (const row of value) {
    if (!isRecord(row) || typeof row.id !== 'string' || !ITEM_ID.test(row.id)) continue;
    items.push({
      id: row.id,
      name: typeof row.name === 'string' && row.name ? row.name : row.id,
      icon: typeof row.icon === 'string' ? row.icon : null,
      fields: row,
    });
  }
  return items.sort((left, right) => left.name.localeCompare(right.name));
}

/** person/list answers { storage, config }: only the stored ones can be changed here. */
export function parseHaPersonList(value: unknown): { storage: HaCollectionItem[]; yaml: HaCollectionItem[] } | null {
  if (!isRecord(value)) return null;
  return { storage: parseHaCollectionList(value.storage) ?? [], yaml: parseHaCollectionList(value.config) ?? [] };
}

export type HaCoreConfig = {
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
  radius: number | null;
  unitSystem: 'metric' | 'us_customary';
  timeZone: string;
  currency: string;
  country: string | null;
  language: string;
  version: string | null;
};

export function parseHaCoreConfig(value: unknown): HaCoreConfig | null {
  if (!isRecord(value)) return null;
  const num = (item: unknown) => (typeof item === 'number' && Number.isFinite(item) ? item : null);
  const units = isRecord(value.unit_system) ? value.unit_system : {};
  return {
    locationName: typeof value.location_name === 'string' ? value.location_name : '',
    latitude: num(value.latitude),
    longitude: num(value.longitude),
    elevation: num(value.elevation),
    radius: num(value.radius),
    unitSystem: units.temperature === '°F' ? 'us_customary' : 'metric',
    timeZone: typeof value.time_zone === 'string' ? value.time_zone : '',
    currency: typeof value.currency === 'string' ? value.currency : '',
    country: typeof value.country === 'string' ? value.country : null,
    language: typeof value.language === 'string' ? value.language : '',
    version: typeof value.version === 'string' ? value.version : null,
  };
}
