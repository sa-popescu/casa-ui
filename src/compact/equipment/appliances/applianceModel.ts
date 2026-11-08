import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';

/**
 * The appliances of the house, read from Home Assistant's registries: the
 * air conditioner, the TV, the litter box and the like. Lights, cameras,
 * sensors and the screens running Casa UI have pages of their own, so a
 * device counts only when it is one of the kinds below.
 *
 * Every entity of an appliance is kept (its controls, its settings, its
 * readings), so its page can offer everything Home Assistant knows about it,
 * the parts it draws specially and the rest in plain rows.
 */

export type ApplianceKind =
  | 'climate'
  | 'tv'
  | 'litter'
  | 'humidifier'
  | 'fan'
  | 'feeder'
  | 'fridge'
  | 'plug'
  | 'vacuum'
  | 'other';

export type ApplianceEntity = {
  entityId: string;
  domain: string;
  // As the page shows it: the name given in Home Assistant, else the
  // entity's own name without the device's in front.
  label: string;
  // The integration's own name for it, for recognising what it is.
  originalName: string;
  category: 'config' | 'diagnostic' | null;
  deviceClass?: string;
  hidden: boolean;
  // The integration behind it (a TV's remote takes that integration's key names).
  platform?: string;
};

export type Appliance = {
  id: string;
  name: string;
  areaId: string | null;
  manufacturer?: string;
  model?: string;
  platform?: string;
  kind: ApplianceKind;
  // What the page and the card are about: the climate entity, the TV's player…
  primaryEntityId: string | null;
  entities: ApplianceEntity[];
};

type DiscoverInput = {
  entities: readonly HaEntityRegistryEntry[];
  devices: readonly HaDeviceRegistryEntry[];
  states: HaEntityStateMap;
};

// Pages of their own elsewhere: the screens (Dispozitive › Ecrane), music
// players, phones.
const SKIPPED_PLATFORMS = new Set(['casaui', 'music_assistant', 'spotify', 'mobile_app', 'cast', 'dlna_dmr']);
// Controls a device may have without being an appliance (a bulb has its
// start-up settings, a motion sensor its delays): only these count for an
// integration's otherwise unknown device.
const CONTROL_DOMAINS = new Set(['switch', 'number', 'select', 'button', 'lock', 'siren', 'valve', 'text']);
const PLUG_PLATFORMS = new Set(['tplink', 'tapo', 'shelly', 'sonoff', 'tuya', 'meross', 'kasa']);

function domainOf(entityId: string) {
  return entityId.split('.', 1)[0] ?? '';
}

function textOf(value: string | undefined) {
  return (value ?? '').toLowerCase();
}

function stripDeviceName(label: string, deviceName: string) {
  const trimmed = label.trim();
  if (!deviceName) return trimmed;
  const lowerLabel = trimmed.toLowerCase();
  const lowerDevice = deviceName.trim().toLowerCase();
  if (lowerLabel.startsWith(`${lowerDevice} `)) return trimmed.slice(deviceName.trim().length + 1).trim();
  return trimmed;
}

function humanizeObjectId(entityId: string) {
  const objectId = entityId.split('.')[1] ?? entityId;
  const words = objectId.replace(/_+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : entityId;
}

function entityLabel(entry: HaEntityRegistryEntry, states: HaEntityStateMap, deviceName: string) {
  if (entry.name?.trim()) return entry.name.trim();
  const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim()) {
    const stripped = stripDeviceName(friendly, deviceName);
    if (stripped) return stripped;
  }
  if (entry.originalName?.trim()) return entry.originalName.trim();
  return humanizeObjectId(entry.entityId);
}

function toCategory(value: string | undefined): ApplianceEntity['category'] {
  return value === 'config' || value === 'diagnostic' ? value : null;
}

function deviceDisplayName(device: HaDeviceRegistryEntry) {
  return (device.nameByUser ?? device.name ?? '').trim();
}

function hasOriginal(entities: readonly ApplianceEntity[], pattern: RegExp) {
  return entities.some((entity) => pattern.test(entity.originalName) || pattern.test(entity.entityId));
}

function isTvPlayer(entity: ApplianceEntity, states: HaEntityStateMap) {
  if (entity.domain !== 'media_player') return false;
  const deviceClass = entity.deviceClass ?? states[entity.entityId]?.rawAttributes?.device_class;
  return deviceClass === 'tv';
}

/** What kind of appliance a device is, or null when it is not one. */
export function classifyAppliance(
  device: HaDeviceRegistryEntry,
  entities: readonly ApplianceEntity[],
  states: HaEntityStateMap,
  platform: string | undefined,
): ApplianceKind | null {
  const visible = entities.filter((entity) => !entity.hidden);
  if (visible.length === 0) return null;
  const domains = new Set(visible.map((entity) => entity.domain));
  // A camera's settings belong to the camera, on the Security page.
  if (domains.has('camera')) return null;
  const text = `${textOf(device.name)} ${textOf(device.nameByUser)} ${textOf(device.model)} ${textOf(device.manufacturer)}`;

  if (domains.has('climate')) return 'climate';
  if (domains.has('humidifier')) return 'humidifier';
  if (domains.has('vacuum')) return 'vacuum';
  if (domains.has('water_heater') || domains.has('lawn_mower')) return 'other';
  if (/litter|litier/.test(text) || hasOriginal(entities, /induction.?clean/i)) return 'litter';
  if (/feeder|hr[aă]nitor/.test(text) || hasOriginal(entities, /manual.?feed/i)) return 'feeder';
  if (/refrigerator|fridge|frigider|freezer|congelator/.test(text)) return 'fridge';
  if (domains.has('fan')) return 'fan';
  if (entities.some((entity) => isTvPlayer(entity, states)) || (domains.has('remote') && /\btv\b|bravia|televiz/.test(text))) {
    return 'tv';
  }
  const hasPower = visible.some((entity) => entity.domain === 'sensor' && entity.deviceClass === 'power');
  if (hasPower && (/plug|socket|priz/.test(text) || PLUG_PLATFORMS.has(platform ?? ''))) return 'plug';
  if (platform === 'tuya_local') {
    const controls = visible.filter((entity) => CONTROL_DOMAINS.has(entity.domain) && entity.category !== 'diagnostic');
    if (controls.length >= 2 && !domains.has('light')) return 'other';
  }
  return null;
}

function primaryOf(kind: ApplianceKind, entities: readonly ApplianceEntity[], states: HaEntityStateMap) {
  const first = (domain: string, filter: (entity: ApplianceEntity) => boolean = () => true) =>
    entities.find((entity) => entity.domain === domain && !entity.hidden && filter(entity))?.entityId ??
    entities.find((entity) => entity.domain === domain && filter(entity))?.entityId ??
    null;
  switch (kind) {
    case 'climate':
      return first('climate');
    case 'humidifier':
      return first('humidifier');
    case 'fan':
      return first('fan');
    case 'vacuum':
      return first('vacuum');
    case 'tv':
      return first('media_player', (entity) => isTvPlayer(entity, states)) ?? first('media_player') ?? first('remote');
    case 'plug':
      return first('switch', (entity) => entity.category === null);
    case 'feeder':
      return entities.find((entity) => entity.domain === 'number' && /manual.?feed|_feed$/i.test(`${entity.originalName} ${entity.entityId}`))?.entityId ?? null;
    case 'fridge':
      return first('number', (entity) => /temperature/i.test(`${entity.originalName} ${entity.entityId}`));
    default:
      return null;
  }
}

/**
 * A TV usually reaches Home Assistant through several integrations, and a
 * universal media player put over them is what the household uses, while
 * the parts are hidden. That player has no device of its own: when exactly
 * one TV's own player is hidden and exactly one such universal TV player
 * exists, it stands in for the TV's.
 */
function linkUniversalTvPlayer(appliances: Appliance[], entities: readonly HaEntityRegistryEntry[], states: HaEntityStateMap) {
  const registryById = new Map(entities.map((entry) => [entry.entityId, entry] as const));
  const tvsWithHiddenPlayer = appliances.filter((appliance) => {
    if (appliance.kind !== 'tv') return false;
    const players = appliance.entities.filter((entity) => entity.domain === 'media_player');
    return players.length > 0 && players.every((entity) => entity.hidden);
  });
  if (tvsWithHiddenPlayer.length !== 1) return;
  const loosePlayers = Object.entries(states).filter(([entityId, state]) => {
    if (domainOf(entityId) !== 'media_player') return false;
    const entry = registryById.get(entityId);
    if (entry && (entry.deviceId || entry.hiddenBy || entry.disabledBy)) return false;
    return state.rawAttributes?.device_class === 'tv' || state.mediaDeviceClass === 'tv';
  });
  if (loosePlayers.length !== 1) return;
  const [entityId, state] = loosePlayers[0]!;
  const tv = tvsWithHiddenPlayer[0]!;
  const friendly = state.rawAttributes?.friendly_name;
  tv.entities = [
    {
      entityId,
      domain: 'media_player',
      label: typeof friendly === 'string' && friendly.trim() ? friendly.trim() : humanizeObjectId(entityId),
      originalName: '',
      category: null,
      deviceClass: 'tv',
      hidden: false,
    },
    ...tv.entities,
  ];
  tv.primaryEntityId = entityId;
}

const KIND_ORDER: readonly ApplianceKind[] = ['climate', 'tv', 'humidifier', 'fan', 'fridge', 'feeder', 'litter', 'vacuum', 'plug', 'other'];

/** The appliances of the house, in a steady order: by kind, then by name. */
export function discoverAppliances({ entities, devices, states }: DiscoverInput): Appliance[] {
  const byDevice = new Map<string, HaEntityRegistryEntry[]>();
  entities.forEach((entry) => {
    if (!entry.deviceId || entry.disabledBy) return;
    const list = byDevice.get(entry.deviceId) ?? [];
    list.push(entry);
    byDevice.set(entry.deviceId, list);
  });

  const appliances: Appliance[] = [];
  devices.forEach((device) => {
    if (device.entryType === 'service' || device.disabledBy) return;
    const entries = (byDevice.get(device.id) ?? []).filter((entry) => states[entry.entityId] !== undefined);
    if (entries.length === 0) return;
    const platform = entries.map((entry) => entry.platform).find(Boolean);
    if (entries.every((entry) => SKIPPED_PLATFORMS.has(entry.platform ?? ''))) return;
    const name = deviceDisplayName(device);
    const applianceEntities: ApplianceEntity[] = entries
      .map((entry) => ({
        entityId: entry.entityId,
        domain: domainOf(entry.entityId),
        label: entityLabel(entry, states, name),
        originalName: entry.originalName ?? '',
        category: toCategory(entry.entityCategory),
        deviceClass: entry.deviceClass,
        hidden: Boolean(entry.hiddenBy),
        platform: entry.platform,
      }))
      .sort((left, right) => left.entityId.localeCompare(right.entityId));
    const kind = classifyAppliance(device, applianceEntities, states, platform);
    if (!kind) return;
    appliances.push({
      id: device.id,
      name: name || humanizeObjectId(applianceEntities[0]!.entityId),
      areaId: device.areaId ?? entries.find((entry) => entry.areaId)?.areaId ?? null,
      manufacturer: device.manufacturer,
      model: device.model,
      platform,
      kind,
      primaryEntityId: primaryOf(kind, applianceEntities, states),
      entities: applianceEntities,
    });
  });

  linkUniversalTvPlayer(appliances, entities, states);
  return appliances.sort(
    (left, right) =>
      KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind) || left.name.localeCompare(right.name),
  );
}

// ── What a card says ───────────────────────────────────────────────────────

const OFF_STATES = new Set(['off', 'unavailable', 'unknown', 'standby', 'idle', '']);

export function isUnavailable(state: string | undefined) {
  return state === undefined || state === 'unavailable';
}

/** Whether the appliance is running now, for the "On" filter. */
export function isApplianceActive(appliance: Appliance, states: HaEntityStateMap): boolean {
  const primary = appliance.primaryEntityId ? states[appliance.primaryEntityId] : undefined;
  switch (appliance.kind) {
    case 'climate':
    case 'humidifier':
    case 'fan':
    case 'tv':
    case 'plug':
      return primary !== undefined && !OFF_STATES.has(primary.state);
    case 'vacuum':
      return primary?.state === 'cleaning' || primary?.state === 'returning';
    case 'feeder':
      return appliance.entities.some((entity) => entity.domain === 'sensor' && states[entity.entityId]?.state === 'feeding');
    default:
      return false;
  }
}

/**
 * What needs someone: a problem the appliance reports, a door left open, an
 * appliance Home Assistant cannot reach. Entity ids, newest problem first.
 */
export function applianceAttention(appliance: Appliance, states: HaEntityStateMap): string[] {
  const problems = appliance.entities.filter((entity) => {
    if (entity.domain !== 'binary_sensor') return false;
    const state = states[entity.entityId]?.state;
    if (state !== 'on') return false;
    const deviceClass = entity.deviceClass ?? states[entity.entityId]?.rawAttributes?.device_class;
    if (deviceClass === 'problem' || deviceClass === 'safety' || deviceClass === 'moisture' || deviceClass === 'smoke' || deviceClass === 'gas') {
      return true;
    }
    // An open fridge door, not any door sensor on any device.
    return appliance.kind === 'fridge' && deviceClass === 'door';
  });
  const ids = problems.map((entity) => entity.entityId);
  const primary = appliance.primaryEntityId;
  if (primary && isUnavailable(states[primary]?.state)) ids.unshift(primary);
  return ids;
}

/** The entities of one domain, the visible ones first. */
export function entitiesOf(appliance: Appliance, domain: string) {
  return appliance.entities.filter((entity) => entity.domain === domain);
}

/**
 * Finds an entity by what it is: its integration name or its id, whichever
 * matches. The integrations name things in English whatever the language of
 * the house, so those names are the steady part.
 */
export function findEntity(appliance: Appliance, domain: string, pattern: RegExp): ApplianceEntity | undefined {
  return appliance.entities.find(
    (entity) => entity.domain === domain && (pattern.test(entity.originalName) || pattern.test(entity.entityId.split('.')[1] ?? '')),
  );
}
