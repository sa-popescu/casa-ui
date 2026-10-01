import {
  ROOT_CANVAS_COLS,
  type DashboardSection,
  type GridItem,
  type Widget,
  type WidgetKind,
} from '../types/dashboardModels';
import type { HaArea } from '../hooks/useHaLiveConnection';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from './haRegistryPresentation';
import { fallbackTitleFromEntityId } from './haRegistryPresentation';
import { isEntityUnavailable } from './entityAvailability';

/**
 * Builds a first dashboard out of the registries Home Assistant already holds.
 *
 * The premise: a home that has been organised in Home Assistant — areas on
 * floors, devices in areas — has already described itself, and asking the owner
 * to describe it a second time by dragging cards onto an empty canvas is the
 * work a premium dashboard is bought to avoid.
 *
 * Everything below is derived from the registries and the live state map. It
 * invents nothing: no placeholder reading, no demo entity, no card for an
 * entity that is not currently in the state machine. A room with nothing worth
 * a card gets no section, and the caller is told which rooms those were.
 *
 * ## The three rules that shape the result
 *
 * 1. **One card per device, from the domain that device is for.** A Tapo camera
 *    registers three `camera` entities (HD stream, SD stream, SD direct), a
 *    floodlight `light`, a `siren` and two `switch`es. Nine cards for one
 *    camera is not a dashboard. So a device contributes one card, for its
 *    highest-ranked domain, and its accessories are suppressed — with a single
 *    deliberate exception, the lamp on a ceiling fan, which is a separate thing
 *    people reach for.
 * 2. **Controls before readings.** A room with three lights and eight
 *    diagnostic sensors is a lighting room. Readings are capped and only
 *    admitted when their device class is one a person reads off a wall:
 *    temperature, humidity, motion, a door. A router's packet counter is not a
 *    card.
 * 3. **Only what exists.** Every candidate must be enabled, un-hidden, carry no
 *    `entity_category`, belong to a device that is not `entry_type: "service"`,
 *    and be present in the state map. The registry keeps rows for entities that
 *    are disabled and therefore have no state at all; those must never reach a
 *    card. An entity Home Assistant reports as unavailable is left out too, and
 *    counted, so the caller can say how many were held back instead of opening
 *    the page on a row of "unavailable" badges. It still counts towards what its
 *    device is *for*: an offline camera must not promote its privacy switch to
 *    stand in for it.
 */

/** Anything richer than this would couple the generator to the widget runtime. */
export type GeneratorEntityState = {
  state: string;
  rawAttributes?: Record<string, unknown>;
};

export type DashboardGeneratorInput = {
  areas: readonly HaArea[];
  devices: readonly HaDeviceRegistryEntry[];
  entities: readonly HaEntityRegistryEntry[];
  states: Readonly<Record<string, GeneratorEntityState | undefined>>;
  /**
   * The areas of the property the user is looking at. `null` means "every area
   * this instance has", which is the right answer only when the instance holds
   * a single home.
   */
  allowedAreaIds?: readonly string[] | null;
};

export type GeneratedRoom = {
  areaId: string;
  name: string;
  sectionId: string;
  cardCount: number;
  /** Deduplicated, in the order the cards appear. Drives the summary copy. */
  kinds: WidgetKind[];
};

export type DashboardGeneratorPlan = {
  sections: DashboardSection[];
  widgets: Widget[];
  rooms: GeneratedRoom[];
  /** Areas inside the scope that produced nothing. Named, never silently lost. */
  emptyAreaNames: string[];
  cardCount: number;
  /**
   * Cards that would have been placed but for an entity Home Assistant reports
   * as unavailable. Counted per card slot, not per entity, so a camera with a
   * dead SD stream and a live HD stream does not count as held back.
   */
  skippedUnavailableCount: number;
};

/**
 * What a device is *for*, most specific first. The winner decides which single
 * card the device contributes; everything else it exposes is an accessory of
 * that thing rather than a thing of its own.
 *
 * A humidifier and a water heater rank above their `switch` accessories: one
 * represented by its "Display" toggle would be a worse answer than its own
 * card. A valve and a siren rank above `switch` for the same reason, below
 * everything that already had a card, so no existing device changes card.
 * Buttons, selects and numbers come last: they are a device's card only when
 * the device has nothing else (a pet feeder's "Feed").
 */
const DEVICE_PRIMARY_DOMAIN_RANKING: readonly string[] = [
  'alarm_control_panel',
  'climate',
  'water_heater',
  'humidifier',
  'vacuum',
  'camera',
  'media_player',
  'cover',
  'valve',
  'lock',
  'fan',
  'light',
  'siren',
  'switch',
  'input_boolean',
  'button',
  'input_button',
  'select',
  'input_select',
  'number',
  'input_number',
  'scene',
  'script',
];

/**
 * The one accessory worth its own card. A ceiling fan registers `fan` and
 * `light` on the same device and both are reached for independently; every
 * other secondary control on a device (a camera's privacy switch, an air
 * conditioner's "X-Fan" toggle, a pet feeder's indicator lamp) belongs inside
 * the primary card's detail view, not on the canvas.
 */
const SECONDARY_DOMAINS_BY_PRIMARY: Readonly<Record<string, readonly string[]>> = {
  fan: ['light'],
};

const CONTROL_DOMAIN_TO_KIND: Readonly<Record<string, WidgetKind>> = {
  light: 'light',
  switch: 'switch',
  climate: 'climate',
  camera: 'camera',
  media_player: 'media',
  alarm_control_panel: 'alarm',
  vacuum: 'vacuum',
  lock: 'lock',
  cover: 'cover',
  fan: 'fan',
  input_boolean: 'switch',
  humidifier: 'humidifier',
  water_heater: 'water_heater',
  valve: 'valve',
  siren: 'siren',
  input_number: 'number',
  number: 'number',
  input_select: 'select',
  select: 'select',
  // One tap runs them.
  scene: 'action',
  script: 'action',
  button: 'action',
  input_button: 'action',
};

/**
 * Readings a person actually reads off a wall. Everything outside this list —
 * data rates, packet counters, signal strength, uptime, external IP — is real
 * data that belongs on a diagnostics surface, not on the home screen.
 */
const SENSOR_READING_DEVICE_CLASSES: readonly string[] = [
  'temperature',
  'humidity',
  'illuminance',
  'carbon_dioxide',
  'carbon_monoxide',
  'pm25',
  'pm10',
  'volatile_organic_compounds',
  'aqi',
  'power',
  'energy',
  'water',
  'gas',
  'pressure',
  'moisture',
];

const BINARY_SENSOR_READING_DEVICE_CLASSES: readonly string[] = [
  'motion',
  'occupancy',
  'presence',
  'door',
  'window',
  'garage_door',
  'opening',
  'smoke',
  'gas',
  'carbon_monoxide',
  'moisture',
  'problem',
  'safety',
];

/** Reading priority inside a room, so the cap keeps the useful two. */
const READING_DEVICE_CLASS_PRIORITY: readonly string[] = [
  'motion',
  'occupancy',
  'presence',
  'door',
  'window',
  'opening',
  'smoke',
  'gas',
  'carbon_monoxide',
  'moisture',
  'safety',
  'problem',
  'temperature',
  'humidity',
  'carbon_dioxide',
  'pm25',
  'pm10',
  'volatile_organic_compounds',
  'aqi',
  'illuminance',
  'power',
  'energy',
  'water',
  'pressure',
  'garage_door',
];

/**
 * Card order inside a room. Lighting first because it is what a hand reaches
 * for on entering; cameras last among the controls because they are the tallest
 * card and would otherwise push everything below the fold; settings and
 * scenes after the devices, so they never crowd one out of a full room;
 * readings after all of them.
 */
const CARD_KIND_ORDER: readonly WidgetKind[] = [
  'light',
  'switch',
  'climate',
  'humidifier',
  'water_heater',
  'fan',
  'cover',
  'valve',
  'lock',
  'media',
  'vacuum',
  'alarm',
  'siren',
  'camera',
  'select',
  'number',
  'action',
  'sensor',
];

/** Sizes copied from the catalog's own defaults so a generated card is an ordinary card. */
const CARD_SIZE_BY_KIND: Readonly<Record<WidgetKind, { w: number; h: number }>> = {
  light: { w: 2, h: 1 },
  switch: { w: 2, h: 1 },
  climate: { w: 2, h: 2 },
  camera: { w: 2, h: 3 },
  sensor: { w: 1, h: 1 },
  media: { w: 3, h: 3 },
  alarm: { w: 2, h: 2 },
  vacuum: { w: 2, h: 2 },
  lock: { w: 1, h: 1 },
  cover: { w: 2, h: 1 },
  fan: { w: 2, h: 3 },
  members: { w: 3, h: 2 },
  action: { w: 2, h: 1 },
  number: { w: 2, h: 1 },
  select: { w: 2, h: 1 },
  humidifier: { w: 2, h: 2 },
  water_heater: { w: 2, h: 2 },
  valve: { w: 2, h: 1 },
  siren: { w: 2, h: 1 },
};

/** A room is a glance, not an inventory. Beyond this the user curates. */
export const MAX_CARDS_PER_ROOM = 8;
/** Controls are the point; readings ride along. */
export const MAX_READING_CARDS_PER_ROOM = 2;
/**
 * Scenes, scripts and buttons a room shows at most. A room with a dozen
 * scripts assigned to it is a list for the automations page, not for Home.
 */
export const MAX_ACTION_CARDS_PER_ROOM = 4;

/** Every section the generator writes carries this prefix; it is how a later run finds its own work. */
export const GENERATED_SECTION_ID_PREFIX = 'section-generated-';

export function isGeneratedSectionId(sectionId: string): boolean {
  return sectionId.startsWith(GENERATED_SECTION_ID_PREFIX);
}

/**
 * Derived from the area and the entity, never from a counter, so rebuilding the
 * same home yields the same ids. The kind stays in front, as the catalog's own
 * ids do.
 */
/**
 * Generated rooms sit two to a row on a wide canvas and one to a row on a
 * narrow one, so every room section on Home has the same width.
 */
export const GENERATED_SECTION_COLUMNS = ROOT_CANVAS_COLS / 2;
const GENERATED_SECTION_TWO_UP_MIN_COLS = 8;

/** The width a generated room section takes on a canvas of `cols` columns. */
export function resolveGeneratedSectionColumns(cols: number): number {
  const safeCols = Math.max(1, Math.round(cols));
  return safeCols >= GENERATED_SECTION_TWO_UP_MIN_COLS ? Math.floor(safeCols / 2) : safeCols;
}

/**
 * True while a section still has the width the generator gave it. Once someone
 * sets its columns by hand, their choice is kept.
 */
export function usesGeneratedSectionSpan(
  section: Pick<DashboardSection, 'id' | 'kind' | 'stackColumns' | 'stackColumnsMode'>,
): boolean {
  return (
    section.kind === 'stack-grid' &&
    isGeneratedSectionId(section.id) &&
    section.stackColumnsMode === 'manual' &&
    section.stackColumns === GENERATED_SECTION_COLUMNS
  );
}

function generatedWidgetId(kind: WidgetKind, areaId: string, entityId: string): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  return `${kind}.generated_${slug(areaId)}__${slug(entityId)}`;
}

function domainOf(entityId: string): string {
  const separator = entityId.indexOf('.');
  return separator === -1 ? '' : entityId.slice(0, separator);
}

function readFriendlyName(state: GeneratorEntityState | undefined): string | undefined {
  const raw = state?.rawAttributes?.friendly_name;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/**
 * The name the registry already holds, never a name this module made up. The
 * entity id is the last resort and is only ever reformatted, not invented.
 */
function resolveCardTitle(
  entity: HaEntityRegistryEntry,
  state: GeneratorEntityState | undefined,
): string {
  return (
    entity.name?.trim() ||
    readFriendlyName(state) ||
    entity.originalName?.trim() ||
    fallbackTitleFromEntityId(entity.entityId)
  );
}

type Candidate = {
  entity: HaEntityRegistryEntry;
  domain: string;
  deviceId: string | null;
  kind: WidgetKind;
  title: string;
  /** Only set for readings; drives priority and per-class deduplication. */
  deviceClass: string | null;
};

type Eligibility = 'eligible' | 'excluded' | 'unavailable';

function classifyEntity(
  entity: HaEntityRegistryEntry,
  device: HaDeviceRegistryEntry | undefined,
  states: DashboardGeneratorInput['states'],
): Eligibility {
  // Diagnostic and configuration entities describe the installation, not the
  // home. This is the same distinction the area-assignment assistant draws.
  if (entity.entityCategory) return 'excluded';
  if (entity.disabledBy || entity.hiddenBy) return 'excluded';
  if (domainOf(entity.entityId) === 'update') return 'excluded';
  if (device?.entryType === 'service') return 'excluded';
  if (device?.disabledBy) return 'excluded';
  // The registry keeps rows for entities that were never brought up. Without a
  // state there is nothing to show and nothing to command.
  const state = states[entity.entityId];
  if (state === undefined) return 'excluded';
  return isEntityUnavailable(entity.entityId, state.state) ? 'unavailable' : 'eligible';
}

/**
 * Among several entities of the same domain on the same device, the one a
 * person would pick. Shorter names win, because Home Assistant builds the
 * variants by appending: "cam1 SD Stream (Direct)" is the derived one and
 * "Tapo-Entrance HD Stream" is not shorter than "cam2 SD Stream" — so the
 * entity id length breaks the tie deterministically and the id itself settles
 * anything still equal. The point is not that this always picks the nicest
 * label; it is that it picks one, always the same one, without guessing.
 */
function preferPrimaryEntity(left: Candidate, right: Candidate): Candidate {
  if (left.entity.entityId.length !== right.entity.entityId.length) {
    return left.entity.entityId.length < right.entity.entityId.length ? left : right;
  }
  return left.entity.entityId <= right.entity.entityId ? left : right;
}

function rankOf(list: readonly string[], value: string): number {
  const index = list.indexOf(value);
  return index === -1 ? list.length : index;
}

type PackedLayout = { layouts: Map<string, GridItem>; rows: number };

/**
 * First-fit packing across the section width, in the order the cards were
 * chosen. The stack container re-measures itself on mount, so this only has to
 * be sane, not final.
 */
function packCards(
  cards: Array<{ id: string; w: number; h: number }>,
  cols: number,
): PackedLayout {
  const placed: GridItem[] = [];
  const layouts = new Map<string, GridItem>();
  const intersects = (a: GridItem, b: GridItem) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  for (const card of cards) {
    const w = Math.max(1, Math.min(cols, card.w));
    const h = Math.max(1, card.h);
    let position: { x: number; y: number } | null = null;
    const limit = placed.reduce((max, item) => Math.max(max, item.y + item.h), 0) + h;
    for (let y = 0; y <= limit && !position; y += 1) {
      for (let x = 0; x <= cols - w; x += 1) {
        const candidate: GridItem = { i: card.id, x, y, w, h };
        if (!placed.some((item) => intersects(candidate, item))) {
          position = { x, y };
          break;
        }
      }
    }
    const resolved = position ?? { x: 0, y: limit };
    const layout: GridItem = { i: card.id, x: resolved.x, y: resolved.y, w, h };
    placed.push(layout);
    layouts.set(card.id, layout);
  }

  return {
    layouts,
    rows: placed.reduce((max, item) => Math.max(max, item.y + item.h), 0),
  };
}

/**
 * A light group whose members all sit in this room stands for them: one card
 * that switches every bulb, instead of the group and each bulb side by side.
 * A group that reaches into another room is left alone, because dropping its
 * members here would take away cards this room has no other way to show.
 */
function dropMembersCoveredByGroups(
  controls: Candidate[],
  areaEntityIds: ReadonlySet<string>,
  states: DashboardGeneratorInput['states'],
): Candidate[] {
  const covered = new Set<string>();
  for (const candidate of controls) {
    if (candidate.domain !== 'light') continue;
    const members = states[candidate.entity.entityId]?.rawAttributes?.entity_id;
    if (!Array.isArray(members)) continue;
    const memberIds = members.filter((member): member is string => typeof member === 'string');
    if (memberIds.length === 0 || !memberIds.every((memberId) => areaEntityIds.has(memberId))) continue;
    memberIds.forEach((memberId) => covered.add(memberId));
  }
  return covered.size === 0 ? controls : controls.filter((candidate) => !covered.has(candidate.entity.entityId));
}

/**
 * Which integration drives a room's screen best, most capable first. One
 * television reaches Home Assistant through several integrations at once (the
 * installation this was built for registers the same Sony through Bravia TV,
 * Android TV, Google Cast and two Music Assistant players), and each brings its
 * own device, so the one-card-for-each-device rule alone gives one screen five cards.
 * Integrations not listed rank after these; Music Assistant ranks last, because
 * its players are often virtual stand-ins for devices that have their own.
 */
const MEDIA_PLATFORM_PRIORITY: readonly string[] = [
  'braviatv',
  'webostv',
  'samsungtv',
  'androidtv',
  'androidtv_remote',
  'cast',
  'apple_tv',
  'sonos',
  'dlna_dmr',
];

function mediaPlatformRank(candidate: Candidate): number {
  const platform = candidate.entity.platform ?? '';
  if (platform === 'music_assistant') return MEDIA_PLATFORM_PRIORITY.length + 1;
  const index = MEDIA_PLATFORM_PRIORITY.indexOf(platform);
  return index === -1 ? MEDIA_PLATFORM_PRIORITY.length : index;
}

/**
 * One media card per room: the player that is playing right now, otherwise the
 * most capable integration. The others stay reachable from the room's media
 * section, which shows one primary player as well.
 */
function keepOneMediaCard(controls: Candidate[], states: DashboardGeneratorInput['states']): Candidate[] {
  const media = controls.filter((candidate) => candidate.kind === 'media');
  if (media.length <= 1) return controls;
  const isPlaying = (candidate: Candidate) => states[candidate.entity.entityId]?.state === 'playing';
  const [chosen] = [...media].sort((left, right) => {
    const playingDelta = Number(isPlaying(right)) - Number(isPlaying(left));
    if (playingDelta !== 0) return playingDelta;
    const rankDelta = mediaPlatformRank(left) - mediaPlatformRank(right);
    if (rankDelta !== 0) return rankDelta;
    return left.entity.entityId.localeCompare(right.entity.entityId);
  });
  return controls.filter((candidate) => candidate.kind !== 'media' || candidate === chosen);
}

/** The first few run tiles in the order the controls were sorted; see MAX_ACTION_CARDS_PER_ROOM. */
function keepFewActions(controls: Candidate[]): Candidate[] {
  let kept = 0;
  return controls.filter((candidate) => {
    if (candidate.kind !== 'action') return true;
    kept += 1;
    return kept <= MAX_ACTION_CARDS_PER_ROOM;
  });
}

function collectAreaCandidates(
  areaId: string,
  entitiesByArea: Map<string, HaEntityRegistryEntry[]>,
  deviceById: Map<string, HaDeviceRegistryEntry>,
  states: DashboardGeneratorInput['states'],
): { controls: Candidate[]; readings: Candidate[]; unavailableCount: number } {
  const entities = entitiesByArea.get(areaId) ?? [];

  // Pass one: what does each device expose, and what is it for? Unavailable
  // entities take part here, so an offline primary still decides the device.
  const domainsByDevice = new Map<string, Set<string>>();
  const considered: Array<{ entity: HaEntityRegistryEntry; unavailable: boolean }> = [];
  for (const entity of entities) {
    const device = entity.deviceId ? deviceById.get(entity.deviceId) : undefined;
    const eligibility = classifyEntity(entity, device, states);
    if (eligibility === 'excluded') continue;
    considered.push({ entity, unavailable: eligibility === 'unavailable' });
    if (!entity.deviceId) continue;
    const domains = domainsByDevice.get(entity.deviceId) ?? new Set<string>();
    domains.add(domainOf(entity.entityId));
    domainsByDevice.set(entity.deviceId, domains);
  }

  const primaryDomainByDevice = new Map<string, string | null>();
  for (const [deviceId, domains] of domainsByDevice) {
    let primary: string | null = null;
    for (const domain of DEVICE_PRIMARY_DOMAIN_RANKING) {
      if (domains.has(domain)) {
        primary = domain;
        break;
      }
    }
    primaryDomainByDevice.set(deviceId, primary);
  }

  // Pass two: keep one control per (device, admitted domain), and the readings
  // whose device class earns a card.
  const controlByKey = new Map<string, Candidate>();
  const readingByKey = new Map<string, Candidate>();
  // Slots an unavailable entity would have filled. Counted at the end only
  // where no available entity filled the same slot.
  const unavailableSlots = new Set<string>();

  for (const { entity, unavailable } of considered) {
    const domain = domainOf(entity.entityId);
    const state = states[entity.entityId];
    const deviceId = entity.deviceId ?? null;
    const kind = CONTROL_DOMAIN_TO_KIND[domain];

    if (kind) {
      if (deviceId) {
        const primary = primaryDomainByDevice.get(deviceId) ?? null;
        // The device is for something this dashboard cannot draw. Say nothing
        // rather than promoting an accessory to stand in for it.
        if (primary === null) continue;
        const admitted =
          domain === primary ||
          (SECONDARY_DOMAINS_BY_PRIMARY[primary] ?? []).includes(domain);
        if (!admitted) continue;
      }
      // Entities without a device — light groups, helpers — are their own key,
      // because there is no device to fold them into.
      const key = deviceId ? `${deviceId}:${domain}` : `entity:${entity.entityId}`;
      if (unavailable) {
        unavailableSlots.add(`control|${key}`);
        continue;
      }
      const candidate: Candidate = {
        entity,
        domain,
        deviceId,
        kind,
        title: resolveCardTitle(entity, state),
        deviceClass: null,
      };
      const existing = controlByKey.get(key);
      controlByKey.set(key, existing ? preferPrimaryEntity(existing, candidate) : candidate);
      continue;
    }

    if (domain !== 'sensor' && domain !== 'binary_sensor') continue;
    const deviceClass = entity.deviceClass ?? null;
    if (!deviceClass) continue;
    const allowed =
      domain === 'sensor'
        ? SENSOR_READING_DEVICE_CLASSES.includes(deviceClass)
        : BINARY_SENSOR_READING_DEVICE_CLASSES.includes(deviceClass);
    if (!allowed) continue;
    // One reading per class per device: two temperature sensors on one board
    // are one temperature on the dashboard.
    const key = deviceId ? `${deviceId}:${deviceClass}` : `entity:${entity.entityId}`;
    if (unavailable) {
      unavailableSlots.add(`reading|${key}`);
      continue;
    }
    const candidate: Candidate = {
      entity,
      domain,
      deviceId,
      kind: 'sensor',
      title: resolveCardTitle(entity, state),
      deviceClass,
    };
    const existing = readingByKey.get(key);
    readingByKey.set(key, existing ? preferPrimaryEntity(existing, candidate) : candidate);
  }

  const sortedControls = [...controlByKey.values()].sort((left, right) => {
    const kindDelta = rankOf(CARD_KIND_ORDER, left.kind) - rankOf(CARD_KIND_ORDER, right.kind);
    if (kindDelta !== 0) return kindDelta;
    return left.entity.entityId.localeCompare(right.entity.entityId);
  });
  const areaEntityIds = new Set(entities.map((entity) => entity.entityId));
  const controls = keepFewActions(keepOneMediaCard(dropMembersCoveredByGroups(sortedControls, areaEntityIds, states), states));

  const readings = [...readingByKey.values()].sort((left, right) => {
    const classDelta =
      rankOf(READING_DEVICE_CLASS_PRIORITY, left.deviceClass ?? '') -
      rankOf(READING_DEVICE_CLASS_PRIORITY, right.deviceClass ?? '');
    if (classDelta !== 0) return classDelta;
    return left.entity.entityId.localeCompare(right.entity.entityId);
  });

  let unavailableCount = 0;
  for (const slot of unavailableSlots) {
    const separator = slot.indexOf('|');
    const bucket = slot.slice(0, separator);
    const key = slot.slice(separator + 1);
    const filled = bucket === 'control' ? controlByKey.has(key) : readingByKey.has(key);
    if (!filled) unavailableCount += 1;
  }

  return { controls, readings, unavailableCount };
}

/**
 * Areas in the order Home Assistant lists them, narrowed to one property.
 *
 * An area with no floor belongs to no property. With one property that is a
 * distinction without a difference and the area is kept; with two it would have
 * to be shown in both homes at once, so it is left out and the caller reports
 * it as unplaced rather than putting the wrong address on it.
 */
function selectAreas(
  areas: readonly HaArea[],
  allowedAreaIds: readonly string[] | null | undefined,
): HaArea[] {
  if (!allowedAreaIds) return areas.filter((area) => Boolean(area.area_id));
  const allowed = new Set(allowedAreaIds);
  return areas.filter((area) => area.area_id && allowed.has(area.area_id));
}

export function generateDashboardPlan(
  input: DashboardGeneratorInput,
): DashboardGeneratorPlan {
  const deviceById = new Map(input.devices.map((device) => [device.id, device]));
  const entitiesByArea = new Map<string, HaEntityRegistryEntry[]>();
  for (const entity of input.entities) {
    const areaId =
      entity.areaId ?? (entity.deviceId ? deviceById.get(entity.deviceId)?.areaId : undefined);
    if (!areaId) continue;
    const bucket = entitiesByArea.get(areaId);
    if (bucket) bucket.push(entity);
    else entitiesByArea.set(areaId, [entity]);
  }

  const sections: DashboardSection[] = [];
  const widgets: Widget[] = [];
  const rooms: GeneratedRoom[] = [];
  const emptyAreaNames: string[] = [];
  // Two columns of rooms. Each new room goes under the shorter column.
  const columnBottoms: [number, number] = [0, 0];
  let skippedUnavailableCount = 0;

  for (const area of selectAreas(input.areas, input.allowedAreaIds)) {
    const { controls, readings, unavailableCount } = collectAreaCandidates(
      area.area_id,
      entitiesByArea,
      deviceById,
      input.states,
    );
    skippedUnavailableCount += unavailableCount;

    const chosen = [
      ...controls.slice(0, MAX_CARDS_PER_ROOM),
      ...readings.slice(
        0,
        Math.min(
          MAX_READING_CARDS_PER_ROOM,
          Math.max(0, MAX_CARDS_PER_ROOM - Math.min(controls.length, MAX_CARDS_PER_ROOM)),
        ),
      ),
    ];

    if (chosen.length === 0) {
      // No card is the honest answer for a room whose only entities are
      // disabled, diagnostic, or belong to an integration rather than to the
      // room. It is named in the summary so the omission is visible.
      emptyAreaNames.push(area.name);
      continue;
    }

    const sectionId = `${GENERATED_SECTION_ID_PREFIX}${area.area_id}`;
    const cards = chosen.map((candidate) => {
      const size = CARD_SIZE_BY_KIND[candidate.kind];
      return {
        id: generatedWidgetId(candidate.kind, area.area_id, candidate.entity.entityId),
        candidate,
        w: size.w,
        h: size.h,
      };
    });
    const packed = packCards(cards, GENERATED_SECTION_COLUMNS);

    const sectionRows = packed.rows + 1;
    const column = columnBottoms[0] <= columnBottoms[1] ? 0 : 1;
    sections.push({
      id: sectionId,
      kind: 'stack-grid',
      layout: {
        i: sectionId,
        x: column * GENERATED_SECTION_COLUMNS,
        y: columnBottoms[column],
        w: GENERATED_SECTION_COLUMNS,
        h: sectionRows,
      },
      title: area.name,
      stackColumns: GENERATED_SECTION_COLUMNS,
      stackColumnsMode: 'manual',
      stackShowBackground: true,
      stackShowBorder: true,
      stackShowHeader: true,
      stackUseFavoritesGrid: false,
    });
    columnBottoms[column] += sectionRows;

    for (const card of cards) {
      widgets.push({
        id: card.id,
        kind: card.candidate.kind,
        title: card.candidate.title,
        entityId: card.candidate.entity.entityId,
        isFavorite: false,
        placementPolicy: 'manual',
        parentSectionId: sectionId,
        // The live state at generation time. From the first render on, the
        // cards read the state map themselves.
        status: input.states[card.candidate.entity.entityId]?.state ?? '',
        isOn: input.states[card.candidate.entity.entityId]?.state === 'on',
        layout: packed.layouts.get(card.id) ?? {
          i: card.id,
          x: 0,
          y: 0,
          w: card.w,
          h: card.h,
        },
      });
    }

    rooms.push({
      areaId: area.area_id,
      name: area.name,
      sectionId,
      cardCount: cards.length,
      kinds: [...new Set(cards.map((card) => card.candidate.kind))],
    });
  }

  return {
    sections,
    widgets,
    rooms,
    emptyAreaNames,
    cardCount: widgets.length,
    skippedUnavailableCount,
  };
}
