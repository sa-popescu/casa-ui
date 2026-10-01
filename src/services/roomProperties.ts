/**
 * Properties: the level above floors.
 *
 * Home Assistant has no notion of a property (a building, an address). It has
 * floors and areas, and one instance can perfectly well manage two homes at
 * once — an apartment on the ninth floor at one address and a house with a
 * cellar, a ground floor and an upper floor at another. Presented as one flat
 * list of floors those two homes read as one impossible building.
 *
 * This module derives properties from the floor registry. It never writes to
 * the registry: floor and area names belong to the user. The only thing that
 * can be stored is the correction the user makes here, in the app's own
 * configuration.
 *
 * ## The derivation, and why this one
 *
 * The null hypothesis is ONE property. A dashboard that splits a normal home
 * with "Ground floor", "First floor" and "Basement" into three properties is
 * far worse than one that fails to split a genuine second home, because the
 * first breaks every installation while the second breaks the rare one. So the
 * grouping only splits on positive evidence of separation, and the only signal
 * that is positive evidence is a floor name that carries a property qualifier
 * in front of a separator: "Răzmirești - Parter". Nobody writes that unless
 * they had two places to tell apart and no field to put them in.
 *
 * Signals that were considered and rejected as the primary rule:
 *
 * - *First token of the floor id.* Real ids do not cooperate. In the
 *   installation this was built for, "Etaj 9" has the id
 *   `acasa_soseaua_salaj_261` — the id records the address, the name records
 *   the storey, and the two never agree. Worse, a plain single home yields
 *   `piano_terra`, `primo_piano`, `seminterrato`, whose first tokens all
 *   differ, so id-token grouping would shatter an ordinary home into three
 *   properties. It survives here only as a secondary rescue (below).
 * - *Level continuity.* Clustering 22, 9, 1, 0, -1 by gaps happens to give the
 *   right answer for this installation, but it is a coincidence of the data.
 *   A duplex at levels 0 and 1 in one building and a studio at level 2 in
 *   another would merge; a home with a detached garage at level -3 would split.
 *   Levels describe height, not address.
 * - *Area names.* The areas here do carry the property in parentheses —
 *   "Bucătărie (Razmiresti)" — but only because there was nowhere else to put
 *   it, and only on the floors that needed disambiguating. Parsing user text
 *   out of parentheses to decide the shape of the interface is guessing.
 *
 * So: derive from the name prefix, keep everything else in one remainder
 * group, and let the user correct both the grouping and the names. The
 * derivation is a default, not a claim.
 *
 * ## The rules, in order
 *
 * 1. A floor whose name is "<prefix><separator><rest>" — with a spaced dash,
 *    slash, pipe or a colon — proposes `prefix` as its property.
 * 2. If every floor proposes the same prefix, or no floor proposes one, there
 *    is exactly one property and no evidence of a second.
 * 3. Floors that propose nothing fall into a single remainder property. They
 *    are NOT split into one property each: absence of a qualifier is not
 *    evidence of separation.
 * 4. Rescue pass: a floor in the remainder whose id or alias begins with the
 *    token sequence of an established prefix joins that prefix's property.
 *    This is what catches a floor renamed from "Răzmirești - Beci" to "Beci"
 *    while the id stayed `razmiresti_beci`.
 * 5. The user's stored assignments are applied last and win over everything.
 */

export type PropertyFloorInput = {
  floor_id: string;
  name: string;
  aliases?: string[];
  level?: number | null;
};

export type PropertyAreaInput = {
  area_id: string;
  floor_id?: string | null;
};

export type RoomProperty = {
  id: string;
  /**
   * The name the derivation produced, before any user override. `null` when
   * nothing in the registry names this group — never a raw id.
   */
  derivedName: string | null;
  /** What the interface shows. `null` means "the user has to name this one". */
  name: string | null;
  /**
   * True when the name was not read off a shared prefix, so it is a guess the
   * user should confirm. Drives the "name this home" affordance.
   */
  needsName: boolean;
  origin: 'prefix' | 'remainder' | 'custom';
  floorIds: string[];
  areaIds: string[];
};

export type RoomPropertyOverrides = {
  /** Floor id → property id. Moves a floor out of the group it was derived into. */
  floorAssignments: Record<string, string>;
  /** Property id → the name the user gave it. */
  names: Record<string, string>;
};

export const EMPTY_ROOM_PROPERTY_OVERRIDES: RoomPropertyOverrides = {
  floorAssignments: {},
  names: {},
};

/** The app id this feature owns inside the shared app configuration document. */
export const ROOM_PROPERTIES_APP_ID = 'rooms.properties';

/** Per-device, not shared: which property this browser is looking at. */
export const SELECTED_PROPERTY_STORAGE_KEY = 'ha.dashboard.rooms.selectedPropertyId.v1';

export const REMAINDER_PROPERTY_ID = 'remainder';
const PREFIX_PROPERTY_ID_PREFIX = 'prefix:';
const CUSTOM_PROPERTY_ID_PREFIX = 'custom:';

/**
 * Separators only count with the spacing a human uses when qualifying a name.
 * Requiring the spaces keeps "Sub-sol" and "Wi-Fi room" out of the split, and a
 * colon is accepted with a trailing space only for the same reason.
 */
const NAME_SEPARATORS = [' - ', ' – ', ' — ', ' | ', ' / ', ': '];

const MIN_PREFIX_LENGTH = 2;

function stripDiacritics(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Comparison key for a piece of registry text. Romanian comma-below ș and ț,
 * Italian accents and casing all have to fall away before "Răzmirești" in a
 * name can be recognised as the same thing as `razmiresti` in an id.
 */
export function normalizePropertyKey(value: string) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(value: string) {
  const normalized = normalizePropertyKey(value);
  return normalized ? normalized.split(' ') : [];
}

function startsWithTokens(candidate: string[], prefix: string[]) {
  if (prefix.length === 0 || candidate.length < prefix.length) return false;
  return prefix.every((token, index) => candidate[index] === token);
}

/**
 * The property qualifier a floor name proposes, or null when it proposes none.
 * Exported for the tests, which is where the messy real names are pinned down.
 */
export function readFloorNamePrefix(name: string): string | null {
  const trimmed = name.trim();
  for (const separator of NAME_SEPARATORS) {
    const index = trimmed.indexOf(separator);
    if (index < 0) continue;
    const prefix = trimmed.slice(0, index).trim();
    const rest = trimmed.slice(index + separator.length).trim();
    if (prefix.length < MIN_PREFIX_LENGTH || rest.length === 0) continue;
    if (!normalizePropertyKey(prefix)) continue;
    return prefix;
  }
  return null;
}

function propertyIdForPrefix(key: string) {
  return `${PREFIX_PROPERTY_ID_PREFIX}${key.replace(/ /g, '-')}`;
}

export function isCustomPropertyId(id: string) {
  return id.startsWith(CUSTOM_PROPERTY_ID_PREFIX);
}

/** Builds an id for a property the user creates by hand while regrouping. */
export function nextCustomPropertyId(existingIds: Iterable<string>) {
  const used = new Set<number>();
  for (const id of existingIds) {
    if (!isCustomPropertyId(id)) continue;
    const parsed = Number.parseInt(id.slice(CUSTOM_PROPERTY_ID_PREFIX.length), 10);
    if (Number.isSafeInteger(parsed)) used.add(parsed);
  }
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return `${CUSTOM_PROPERTY_ID_PREFIX}${candidate}`;
}

type WorkingGroup = {
  id: string;
  origin: RoomProperty['origin'];
  derivedName: string | null;
  floorIds: string[];
};

/**
 * Groups floors into properties and attaches every area to the property of its
 * floor. Pure: it reads the registries and the stored overrides and returns a
 * new list, ordered by the position of each property's first floor so the
 * switch follows the order the user already arranged in Home Assistant.
 */
export function deriveRoomProperties(
  floors: readonly PropertyFloorInput[],
  areas: readonly PropertyAreaInput[],
  overrides: RoomPropertyOverrides = EMPTY_ROOM_PROPERTY_OVERRIDES,
): RoomProperty[] {
  if (floors.length === 0) return [];

  // Rule 1: read the qualifier each floor proposes.
  const prefixByFloorId = new Map<string, { key: string; label: string }>();
  const labelByKey = new Map<string, string>();
  for (const floor of floors) {
    const label = readFloorNamePrefix(floor.name);
    if (!label) continue;
    const key = normalizePropertyKey(label);
    prefixByFloorId.set(floor.floor_id, { key, label });
    if (!labelByKey.has(key)) labelByKey.set(key, label);
  }

  const distinctKeys = new Set([...prefixByFloorId.values()].map((entry) => entry.key));
  // Rule 2: one qualifier for the whole registry, or none at all, is a single
  // property. Nothing here separates one home from another.
  const hasEvidenceOfSeparation =
    distinctKeys.size > 1 || (distinctKeys.size === 1 && prefixByFloorId.size < floors.length);

  const assignmentByFloorId = new Map<string, string>();
  if (hasEvidenceOfSeparation) {
    for (const floor of floors) {
      const prefix = prefixByFloorId.get(floor.floor_id);
      if (prefix) assignmentByFloorId.set(floor.floor_id, propertyIdForPrefix(prefix.key));
    }

    // Rule 4: rescue a floor whose name lost its qualifier but whose id or
    // alias still carries it.
    const knownKeys = [...distinctKeys].map((key) => ({ key, tokens: tokenize(key) }));
    for (const floor of floors) {
      if (assignmentByFloorId.has(floor.floor_id)) continue;
      const candidates = [floor.floor_id, ...(floor.aliases ?? [])].map(tokenize);
      const match = knownKeys.find((entry) =>
        candidates.some((candidate) => startsWithTokens(candidate, entry.tokens)),
      );
      if (match) assignmentByFloorId.set(floor.floor_id, propertyIdForPrefix(match.key));
    }
  }

  // Rule 5: the user's corrections win, and may name a property that no
  // derivation produced.
  for (const floor of floors) {
    const override = overrides.floorAssignments[floor.floor_id];
    if (typeof override === 'string' && override.trim()) {
      assignmentByFloorId.set(floor.floor_id, override.trim());
    }
  }

  const groups: WorkingGroup[] = [];
  const groupById = new Map<string, WorkingGroup>();
  const ensureGroup = (id: string): WorkingGroup => {
    const existing = groupById.get(id);
    if (existing) return existing;
    const key = id.startsWith(PREFIX_PROPERTY_ID_PREFIX)
      ? id.slice(PREFIX_PROPERTY_ID_PREFIX.length).replace(/-/g, ' ')
      : '';
    const created: WorkingGroup = {
      id,
      origin: id.startsWith(PREFIX_PROPERTY_ID_PREFIX)
        ? 'prefix'
        : id === REMAINDER_PROPERTY_ID
          ? 'remainder'
          : 'custom',
      derivedName: key ? labelByKey.get(key) ?? null : null,
      floorIds: [],
    };
    groups.push(created);
    groupById.set(id, created);
    return created;
  };

  for (const floor of floors) {
    // Rule 3: everything unqualified shares one remainder property.
    const id = assignmentByFloorId.get(floor.floor_id) ?? REMAINDER_PROPERTY_ID;
    ensureGroup(id).floorIds.push(floor.floor_id);
  }

  const floorById = new Map(floors.map((floor) => [floor.floor_id, floor]));
  const areaCountByFloorId = new Map<string, number>();
  for (const area of areas) {
    const floorId = area.floor_id;
    if (!floorId) continue;
    areaCountByFloorId.set(floorId, (areaCountByFloorId.get(floorId) ?? 0) + 1);
  }

  return groups.map((group) => {
    const derivedName =
      group.derivedName ?? deriveNameFromFloors(group.floorIds, floorById, areaCountByFloorId);
    const override = overrides.names[group.id];
    const overrideName = typeof override === 'string' ? override.trim() : '';
    return {
      id: group.id,
      derivedName,
      name: overrideName || derivedName,
      // A prefix group was named by the user in Home Assistant already. Any
      // other group carries a guess, or nothing.
      needsName: !overrideName && group.origin !== 'prefix',
      origin: group.origin,
      floorIds: group.floorIds,
      areaIds: areas
        .filter((area) => area.floor_id && group.floorIds.includes(area.floor_id))
        .map((area) => area.area_id),
    } satisfies RoomProperty;
  });
}

/**
 * A remainder property has no shared name to read, so it borrows the name of
 * the floor that actually holds the rooms — "Etaj 9" for an apartment that is
 * one floor. Only a strict winner is used: with two floors that both hold
 * rooms, or none that do, no name is honest and the user is asked for one.
 */
function deriveNameFromFloors(
  floorIds: readonly string[],
  floorById: Map<string, PropertyFloorInput>,
  areaCountByFloorId: Map<string, number>,
): string | null {
  const [firstFloorId] = floorIds;
  if (firstFloorId === undefined) return null;
  if (floorIds.length === 1) {
    return floorById.get(firstFloorId)?.name.trim() || null;
  }
  let best: { floorId: string; count: number } | null = null;
  let tied = false;
  for (const floorId of floorIds) {
    const count = areaCountByFloorId.get(floorId) ?? 0;
    if (!best || count > best.count) {
      best = { floorId, count };
      tied = false;
    } else if (count === best.count) {
      tied = true;
    }
  }
  if (!best || best.count === 0 || tied) return null;
  return floorById.get(best.floorId)?.name.trim() || null;
}

/** Resolves the property a stored selection points at, falling back to the first. */
export function resolveSelectedProperty(
  properties: readonly RoomProperty[],
  selectedId: string | null,
): RoomProperty | null {
  if (properties.length === 0) return null;
  const match = selectedId ? properties.find((property) => property.id === selectedId) : undefined;
  return match ?? properties[0] ?? null;
}

export function parseRoomPropertyOverrides(value: unknown): RoomPropertyOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return EMPTY_ROOM_PROPERTY_OVERRIDES;
  }
  const record = value as Record<string, unknown>;
  return {
    floorAssignments: readStringMap(record.floorAssignments),
    names: readStringMap(record.names),
  };
}

function readStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!key.trim() || !trimmed) continue;
    result[key] = trimmed;
  }
  return result;
}

/** Drops assignments and names that no longer refer to anything that exists. */
export function pruneRoomPropertyOverrides(
  overrides: RoomPropertyOverrides,
  floors: readonly PropertyFloorInput[],
): RoomPropertyOverrides {
  const floorIds = new Set(floors.map((floor) => floor.floor_id));
  const floorAssignments: Record<string, string> = {};
  for (const [floorId, propertyId] of Object.entries(overrides.floorAssignments)) {
    if (floorIds.has(floorId)) floorAssignments[floorId] = propertyId;
  }
  const liveIds = new Set([
    ...Object.values(floorAssignments),
    ...deriveRoomProperties(floors, [], { floorAssignments, names: {} }).map(
      (property) => property.id,
    ),
  ]);
  const names: Record<string, string> = {};
  for (const [propertyId, name] of Object.entries(overrides.names)) {
    if (liveIds.has(propertyId)) names[propertyId] = name;
  }
  return { floorAssignments, names };
}
