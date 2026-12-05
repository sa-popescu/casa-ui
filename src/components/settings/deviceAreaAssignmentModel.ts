import type { HaArea } from '../../services/haAreas';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';

/**
 * Which devices plausibly stand in a room, and which room the registry already
 * hints at.
 *
 * Home Assistant registers three very different things as "devices": physical
 * hardware, cloud services, and - through HACS - frontend plugins. Only the
 * first kind has a location. On the installation this dashboard was built for,
 * 139 of 175 devices have no area, but just 19 of them are things you could
 * point at in a room. Listing all 139 produces a screen nobody finishes, so the
 * filter below is the feature: it is what turns the job into a short review.
 */

/**
 * Entity domains that describe hardware standing somewhere.
 *
 * `sensor`, `binary_sensor`, `number`, `select`, `button`, `text` and `event`
 * are in the list, but they only ever qualify a device through the category
 * rule in `isPlaceableEntity`: every HACS plugin also exposes a `switch`, and
 * every add-on a pile of sensors, and those all carry an `entity_category`.
 * Domains missing on purpose: `update`, `notify`, `tts`, `weather`, `person`,
 * `zone`, `automation`, `script`, `scene`, `input_*` and `timer` - none of them
 * is a thing with a position in the house.
 */
export const PLACEABLE_ENTITY_DOMAINS: ReadonlySet<string> = new Set([
  'air_quality',
  'binary_sensor',
  'button',
  'camera',
  'climate',
  'cover',
  'device_tracker',
  'event',
  'fan',
  'humidifier',
  'lawn_mower',
  'light',
  'lock',
  'media_player',
  'number',
  'remote',
  'select',
  'sensor',
  'siren',
  'switch',
  'text',
  'vacuum',
  'valve',
  'water_heater',
]);

export type DeviceAreaExclusionReason =
  /** Already placed. Nothing to do. */
  | 'already_placed'
  /** Disabled in the device registry, so it controls nothing right now. */
  | 'device_disabled'
  /** No entities at all - a leftover registry row. */
  | 'no_entities'
  /**
   * `entry_type: "service"`: Home Assistant's own marker for integrations,
   * add-ons, HACS frontend plugins and cloud accounts.
   */
  | 'service_device'
  /**
   * Something carried around rather than standing in a room: a phone or tablet
   * running the Home Assistant app, a GPS tracker, a Casa UI browser, a Music
   * Assistant player that lives in a browser or the companion app. Asking for
   * its room has no right answer.
   */
  | 'portable_device'
  /** Only `update` entities: a firmware channel, not a thing. */
  | 'update_only'
  /** Everything it exposes is diagnostic, configuration, hidden or disabled. */
  | 'no_placeable_entity';

export type DeviceAreaSuggestionBasis =
  /** The device text spells out the area's own name. */
  | 'area_name'
  /** A room word in the device text maps to exactly one of the user's areas. */
  | 'room_word';

export type DeviceAreaSuggestion = {
  areaId: string;
  areaName: string;
  basis: DeviceAreaSuggestionBasis;
};

export type DeviceAreaCandidate = {
  deviceId: string;
  name: string;
  manufacturer?: string;
  model?: string;
  /** Domains of the entities that made it qualify, deduplicated and sorted. */
  placeableDomains: string[];
  entityCount: number;
  /** Pre-selected only when unambiguous; `null` for most rows, by design. */
  suggestion: DeviceAreaSuggestion | null;
};

const COMBINING_MARKS = /[̀-ͯ]/g;

/**
 * Lowercase, unaccented, punctuation-free text.
 *
 * NFD splits a-breve, a-circumflex, i-circumflex, s-comma and t-comma into a
 * base letter plus a combining mark, and the range above removes the marks -
 * which also folds the cedilla spellings onto the same letters, so a device
 * named in one convention still matches an area named in the other.
 */
export function normalizeRoomText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Room words in the four locales the interface speaks, so an English device
 * name can find a Romanian area. Deliberately conservative: bare "camera" is
 * absent because Romanian uses it for any room, and "Camera tehnica" would then
 * read as a bedroom.
 */
const ROOM_WORD_GROUPS: Readonly<Record<string, readonly string[]>> = {
  living: [
    'living', 'living room', 'lounge', 'sitting room',
    'soggiorno', 'salotto', 'salon', 'sejour',
    'sufragerie', 'camera de zi',
  ],
  kitchen: ['kitchen', 'cucina', 'cuisine', 'bucatarie'],
  bedroom: ['bedroom', 'camera da letto', 'chambre', 'dormitor'],
  bathroom: ['bathroom', 'bagno', 'salle de bain', 'baie'],
  hallway: [
    'hallway', 'hall', 'entry', 'entrance', 'corridor',
    'ingresso', 'corridoio', 'entree', 'couloir',
    'hol', 'intrare', 'coridor',
  ],
  office: ['office', 'study', 'ufficio', 'bureau', 'birou'],
  garage: ['garage', 'garaj'],
  pantry: ['pantry', 'dispensa', 'garde manger', 'debara', 'camara'],
  cellar: ['cellar', 'basement', 'cantina', 'cave', 'sous sol', 'beci', 'subsol'],
  dressing: ['dressing', 'walk in closet', 'wardrobe', 'cabina armadio', 'garderoba'],
  terrace: ['terrace', 'balcony', 'patio', 'terrazzo', 'balcone', 'terrasse', 'balcon', 'terasa'],
  garden: ['garden', 'giardino', 'jardin', 'gradina', 'curte'],
  laundry: ['laundry', 'lavanderia', 'buanderie', 'spalatorie'],
  technical: ['technical room', 'boiler room', 'locale tecnico', 'local technique', 'camera tehnica', 'centrala'],
  attic: ['attic', 'loft', 'soffitta', 'grenier', 'mansarda'],
  kids: ['kids room', 'children room', 'nursery', 'cameretta', 'chambre enfant', 'camera copii'],
  dining: ['dining room', 'sala da pranzo', 'salle a manger', 'sala de mese'],
};

/** Whole-word containment on already normalized text. */
function containsPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

function roomWordsIn(normalized: string): Set<string> {
  const keys = new Set<string>();
  for (const [key, aliases] of Object.entries(ROOM_WORD_GROUPS)) {
    if (aliases.some((alias) => containsPhrase(normalized, normalizeRoomText(alias)))) {
      keys.add(key);
    }
  }
  return keys;
}

export type NormalizedSuggestionArea = {
  areaId: string;
  areaName: string;
  normalizedName: string;
  roomWords: Set<string>;
  /**
   * The area is named after nothing but a room word: "Dormitor", not
   * "Dormitor oaspeți (Bradet)".
   */
  isPlainRoomName: boolean;
};

export function normalizeAreasForSuggestions(
  areas: readonly HaArea[],
): NormalizedSuggestionArea[] {
  return areas
    .filter((area) => area.area_id && area.name)
    .map((area) => {
      const normalizedName = normalizeRoomText(area.name);
      const roomWords = roomWordsIn(normalizedName);
      const isPlainRoomName = Object.entries(ROOM_WORD_GROUPS).some(
        ([key, aliases]) => roomWords.has(key) && aliases.some((alias) => normalizeRoomText(alias) === normalizedName),
      );
      return { areaId: area.area_id, areaName: area.name, normalizedName, roomWords, isPlainRoomName };
    });
}

/**
 * Suggest an area from the words the registry already carries - never from
 * anything else, and never when two areas fit equally well.
 *
 * Two passes, in order:
 *
 * 1. The text spells out an area's full name ("Hol intrare"). One hit wins.
 * 2. The text carries a room word ("Bedroom TV" gives bedroom). When several
 *    areas answer to that word, only a plainly named one wins: "Dormitor" is
 *    the bedroom, while "Dormitor oaspeți" would have to be named in full. Two
 *    plain matches, or none, means no suggestion.
 *
 * On this installation that is 7 suggestions across 19 candidates, and the
 * other 12 rows are left blank on purpose. A wrong pre-selection that gets
 * confirmed is worse than an empty dropdown.
 */
export function suggestAreaFromText(
  text: string,
  areas: readonly NormalizedSuggestionArea[],
): DeviceAreaSuggestion | null {
  const haystack = normalizeRoomText(text);
  if (!haystack) return null;

  const namedAreas = areas.filter(
    (area) => area.normalizedName && containsPhrase(haystack, area.normalizedName),
  );
  if (namedAreas.length > 0) {
    // The most specific name wins: a device called "Dormitor oaspeți speaker"
    // names both "Dormitor" and "Dormitor oaspeți", and it means the second one.
    const longest = Math.max(...namedAreas.map((area) => area.normalizedName.length));
    const best = onlyItem(namedAreas.filter((area) => area.normalizedName.length === longest));
    if (!best) return null;
    return { areaId: best.areaId, areaName: best.areaName, basis: 'area_name' };
  }

  const deviceRoomWords = roomWordsIn(haystack);
  if (deviceRoomWords.size === 0) return null;

  const matches = areas.filter((area) =>
    [...area.roomWords].some((key) => deviceRoomWords.has(key)),
  );
  const onlyMatch = onlyItem(matches);
  if (onlyMatch) {
    return { areaId: onlyMatch.areaId, areaName: onlyMatch.areaName, basis: 'room_word' };
  }
  if (matches.length === 0) return null;

  const plain = onlyItem(matches.filter((area) => area.isPlainRoomName));
  if (plain) {
    return { areaId: plain.areaId, areaName: plain.areaName, basis: 'room_word' };
  }
  return null;
}

/** The single item of a list, or undefined when it holds none or several. */
/**
 * Integrations whose `device_tracker` follows a person by GPS. Router based
 * trackers (UniFi, TP-Link, Fritz!Box…) are left out on purpose: they also
 * track the TV and the printer, which do stand in a room.
 */
export const PORTABLE_TRACKER_PLATFORMS: ReadonlySet<string> = new Set([
  'mobile_app',
  'icloud',
  'icloud3',
  'life360',
  'owntracks',
  'gpslogger',
  'traccar',
  'traccar_server',
  'geofency',
  'locative',
  'google_maps',
  'tile',
  'fitbit',
  'garmin_connect',
]);

/**
 * True for a device people carry with them. Home Assistant has no flag for it,
 * so the registry is read for the signs that do not lie: the companion app's
 * own integration, a GPS tracker, a Casa UI browser device, and Music
 * Assistant's Sendspin players, which are the web player and the phone and
 * tablet apps.
 */
export function isPortableDevice(
  device: HaDeviceRegistryEntry,
  entities: readonly HaEntityRegistryEntry[],
): boolean {
  if (entities.some((entity) => entity.platform === 'mobile_app')) return true;
  if (
    entities.some(
      (entity) =>
        domainOf(entity.entityId) === 'device_tracker' &&
        PORTABLE_TRACKER_PLATFORMS.has(entity.platform ?? ''),
    )
  ) {
    return true;
  }
  if (device.manufacturer === 'Casa UI' && device.model === 'Browser') return true;
  if (device.manufacturer === 'Sendspin') return true;
  return false;
}

function onlyItem<T>(items: readonly T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

function domainOf(entityId: string): string {
  const separator = entityId.indexOf('.');
  return separator === -1 ? '' : entityId.slice(0, separator);
}

/**
 * An entity that proves the device is a thing in a room: enabled, visible, and
 * neither a diagnostic readout nor a configuration knob. The category rule is
 * what keeps 75 HACS frontend plugins and every add-on out of the list, since
 * their `switch` and `sensor` entities are all categorised.
 */
export function isPlaceableEntity(entity: HaEntityRegistryEntry): boolean {
  if (entity.entityCategory) return false;
  if (entity.disabledBy || entity.hiddenBy) return false;
  return PLACEABLE_ENTITY_DOMAINS.has(domainOf(entity.entityId));
}

/**
 * Why a device is not offered for placement, or `null` when it is a candidate.
 * Exported so the assistant can say what it left out instead of quietly
 * shrinking a list of 139 to 19.
 */
export function classifyDeviceForAreaAssignment(
  device: HaDeviceRegistryEntry,
  entities: readonly HaEntityRegistryEntry[],
): DeviceAreaExclusionReason | null {
  if (device.areaId) return 'already_placed';
  if (device.disabledBy) return 'device_disabled';
  if (entities.length === 0) return 'no_entities';
  if (device.entryType === 'service') return 'service_device';
  if (isPortableDevice(device, entities)) return 'portable_device';
  if (entities.every((entity) => domainOf(entity.entityId) === 'update')) return 'update_only';
  if (!entities.some(isPlaceableEntity)) return 'no_placeable_entity';
  return null;
}

export function deviceDisplayName(device: HaDeviceRegistryEntry, fallback: string): string {
  return device.nameByUser || device.name || fallback;
}

export type DeviceAreaCandidateReport = {
  candidates: DeviceAreaCandidate[];
  /** How many devices each exclusion reason accounted for. */
  excludedByReason: Record<DeviceAreaExclusionReason, number>;
  /** Devices without an area, candidates included. */
  unplacedCount: number;
};

export function buildDeviceAreaCandidates({
  devices,
  entities,
  areas,
  unnamedLabel,
}: {
  devices: readonly HaDeviceRegistryEntry[];
  entities: readonly HaEntityRegistryEntry[];
  areas: readonly HaArea[];
  unnamedLabel: string;
}): DeviceAreaCandidateReport {
  const entitiesByDevice = new Map<string, HaEntityRegistryEntry[]>();
  for (const entity of entities) {
    if (!entity.deviceId) continue;
    const bucket = entitiesByDevice.get(entity.deviceId);
    if (bucket) bucket.push(entity);
    else entitiesByDevice.set(entity.deviceId, [entity]);
  }

  const normalizedAreas = normalizeAreasForSuggestions(areas);
  const excludedByReason: Record<DeviceAreaExclusionReason, number> = {
    already_placed: 0,
    device_disabled: 0,
    no_entities: 0,
    service_device: 0,
    portable_device: 0,
    update_only: 0,
    no_placeable_entity: 0,
  };
  const candidates: DeviceAreaCandidate[] = [];
  let unplacedCount = 0;

  for (const device of devices) {
    const deviceEntities = entitiesByDevice.get(device.id) ?? [];
    const reason = classifyDeviceForAreaAssignment(device, deviceEntities);
    if (!device.areaId) unplacedCount += 1;
    if (reason) {
      excludedByReason[reason] += 1;
      continue;
    }

    const placeableDomains = [
      ...new Set(deviceEntities.filter(isPlaceableEntity).map((entity) => domainOf(entity.entityId))),
    ].sort();

    // Entity ids carry the hints the device name often lacks, which is why the
    // haystack is built from both. The dot becomes a space so
    // `media_player.hol` and "Hol intrare" meet on the same word boundary.
    const hintText = [
      device.nameByUser,
      device.name,
      device.model,
      ...deviceEntities.map((entity) => entity.entityId.replace('.', ' ')),
      ...deviceEntities.map((entity) => entity.name || entity.originalName),
    ]
      .filter(Boolean)
      .join(' ');

    candidates.push({
      deviceId: device.id,
      name: deviceDisplayName(device, unnamedLabel),
      manufacturer: device.manufacturer,
      model: device.model,
      placeableDomains,
      entityCount: deviceEntities.length,
      suggestion: suggestAreaFromText(hintText, normalizedAreas),
    });
  }

  candidates.sort((left, right) => {
    // Rows with a suggestion first: they are the ones that take one tap.
    if (Boolean(left.suggestion) !== Boolean(right.suggestion)) {
      return left.suggestion ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });

  return { candidates, excludedByReason, unplacedCount };
}
