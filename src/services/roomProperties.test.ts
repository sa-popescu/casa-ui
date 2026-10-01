import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import {
  deriveRoomProperties,
  nextCustomPropertyId,
  parseRoomPropertyOverrides,
  pruneRoomPropertyOverrides,
  readFloorNamePrefix,
  resolveSelectedProperty,
  REMAINDER_PROPERTY_ID,
  type PropertyAreaInput,
  type PropertyFloorInput,
} from './roomProperties';

/**
 * The real registry, read from the installation this feature was built for.
 * Nothing here is tidied: the floor ids do not match their display names, one
 * floor is called "22" at level 22 and holds nothing, and the area names carry
 * the property in parentheses because there was no other field for it.
 */
const REAL_FLOORS: PropertyFloorInput[] = [
  { floor_id: '22', name: '22', level: 22 },
  { floor_id: 'acasa_strada_lalelelor_12', name: 'Etaj 9', level: 9 },
  { floor_id: 'bradet_etaj', name: 'Brădet - Etaj', level: 1 },
  { floor_id: 'bradet_parter', name: 'Brădet - Parter', level: 0 },
  { floor_id: 'bradet_beci', name: 'Brădet - Beci', level: -1 },
];

const REAL_AREAS: PropertyAreaInput[] = [
  { area_id: 'acasa', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'bucatarie', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'debara', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'dormitor', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'hol_intrare', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'sufragerie', floor_id: 'acasa_strada_lalelelor_12' },
  { area_id: 'beci_bradet', floor_id: 'bradet_beci' },
  { area_id: 'bucatarie_bradet', floor_id: 'bradet_parter' },
  { area_id: 'camera_tehnica_bradet', floor_id: 'bradet_parter' },
  { area_id: 'sufragerie_bradet', floor_id: 'bradet_parter' },
  { area_id: 'dormitor_oaspeti_bradet', floor_id: 'bradet_etaj' },
  { area_id: 'dormitor_copii_bradet', floor_id: 'bradet_etaj' },
];

describe('readFloorNamePrefix', () => {
  it('reads the qualifier a spaced separator puts in front of a floor name', () => {
    expect(readFloorNamePrefix('Brădet - Parter')).toBe('Brădet');
    expect(readFloorNamePrefix('Casa mare | Etaj 1')).toBe('Casa mare');
    expect(readFloorNamePrefix('Lalelelor 12: Etaj 9')).toBe('Lalelelor 12');
  });

  it('refuses hyphens that are part of a word, so ordinary names never split', () => {
    expect(readFloorNamePrefix('Sub-sol')).toBeNull();
    expect(readFloorNamePrefix('Piano-terra')).toBeNull();
    expect(readFloorNamePrefix('Etaj 9')).toBeNull();
    expect(readFloorNamePrefix('22')).toBeNull();
    // Nothing on one side of the separator is not a qualifier.
    expect(readFloorNamePrefix('A - ')).toBeNull();
    expect(readFloorNamePrefix(' - Parter')).toBeNull();
  });
});

describe('deriveRoomProperties on the real two-property registry', () => {
  const properties = deriveRoomProperties(REAL_FLOORS, REAL_AREAS);

  it('finds exactly two properties', () => {
    expect(properties).toHaveLength(2);
  });

  it('groups the three Brădet floors by the qualifier in their names', () => {
    const bradet = properties.find((property) => property.name === 'Brădet');
    expect(bradet).toBeDefined();
    expect(bradet?.origin).toBe('prefix');
    expect(bradet?.floorIds).toEqual(['bradet_etaj', 'bradet_parter', 'bradet_beci']);
    expect(bradet?.areaIds).toEqual([
      'beci_bradet',
      'bucatarie_bradet',
      'camera_tehnica_bradet',
      'sufragerie_bradet',
      'dormitor_oaspeti_bradet',
      'dormitor_copii_bradet',
    ]);
    // A prefix the user typed in Home Assistant is a name, not a guess.
    expect(bradet?.needsName).toBe(false);
  });

  it('keeps the ninth-floor apartment and the stray "22" floor in one remainder', () => {
    const remainder = properties.find((property) => property.id === REMAINDER_PROPERTY_ID);
    expect(remainder).toBeDefined();
    expect(remainder?.floorIds).toEqual(['22', 'acasa_strada_lalelelor_12']);
    expect(remainder?.areaIds).toHaveLength(6);
  });

  it('names the remainder after the floor that actually holds rooms, never after an id', () => {
    const remainder = properties.find((property) => property.id === REMAINDER_PROPERTY_ID);
    expect(remainder?.derivedName).toBe('Etaj 9');
    expect(remainder?.name).toBe('Etaj 9');
    // The floor id records the address and the name records the storey. The
    // interface must never show `acasa_strada_lalelelor_12`.
    expect(remainder?.name).not.toContain('acasa_strada_lalelelor_12');
    // It is a guess read off one floor, so the user is invited to correct it.
    expect(remainder?.needsName).toBe(true);
  });

  it('does not let the id/name mismatch merge the apartment into Brădet', () => {
    const bradet = properties.find((property) => property.origin === 'prefix');
    expect(bradet?.floorIds).not.toContain('acasa_strada_lalelelor_12');
  });
});

describe('deriveRoomProperties on a single-property home', () => {
  it('returns one property for a normal home whose floor names share nothing', () => {
    const floors: PropertyFloorInput[] = [
      { floor_id: 'seminterrato', name: 'Seminterrato', level: -1 },
      { floor_id: 'piano_terra', name: 'Piano terra', level: 0 },
      { floor_id: 'primo_piano', name: 'Primo piano', level: 1 },
    ];
    const areas: PropertyAreaInput[] = [
      { area_id: 'cucina', floor_id: 'piano_terra' },
      { area_id: 'camera', floor_id: 'primo_piano' },
    ];
    const properties = deriveRoomProperties(floors, areas);
    // One property means the switch never renders, so the home gains no tap.
    expect(properties).toHaveLength(1);
    const home = at(properties, 0);
    expect(home.floorIds).toEqual(['seminterrato', 'piano_terra', 'primo_piano']);
    expect(home.areaIds).toEqual(['cucina', 'camera']);
  });

  it('returns one property when every floor carries the same qualifier', () => {
    const floors: PropertyFloorInput[] = [
      { floor_id: 'bradet_parter', name: 'Brădet - Parter', level: 0 },
      { floor_id: 'bradet_etaj', name: 'Brădet - Etaj', level: 1 },
    ];
    expect(deriveRoomProperties(floors, [])).toHaveLength(1);
  });

  it('returns one property for a home with a single floor, and none with no floors', () => {
    expect(deriveRoomProperties([{ floor_id: 'p0', name: 'Parter' }], [])).toHaveLength(1);
    expect(deriveRoomProperties([], [])).toHaveLength(0);
  });
});

describe('deriveRoomProperties rescue and override rules', () => {
  it('rescues a floor whose name lost its qualifier but whose id still carries it', () => {
    const floors: PropertyFloorInput[] = [
      { floor_id: 'bradet_parter', name: 'Brădet - Parter', level: 0 },
      // Renamed in Home Assistant, id untouched, as Home Assistant leaves it.
      { floor_id: 'bradet_beci', name: 'Beci', level: -1 },
      { floor_id: 'acasa_strada_lalelelor_12', name: 'Etaj 9', level: 9 },
    ];
    const properties = deriveRoomProperties(floors, []);
    const bradet = properties.find((property) => property.origin === 'prefix');
    expect(bradet?.floorIds).toEqual(['bradet_parter', 'bradet_beci']);
  });

  it('rescues through an alias as well as through the id', () => {
    const floors: PropertyFloorInput[] = [
      { floor_id: 'a', name: 'Casa - Parter' },
      { floor_id: 'b', name: 'Etaj', aliases: ['Casa etaj'] },
      { floor_id: 'c', name: 'Etaj 9' },
    ];
    const properties = deriveRoomProperties(floors, []);
    expect(properties.find((property) => property.origin === 'prefix')?.floorIds).toEqual(['a', 'b']);
    expect(properties.find((property) => property.id === REMAINDER_PROPERTY_ID)?.floorIds).toEqual(['c']);
  });

  it('lets the user move the stray "22" floor into Brădet', () => {
    const properties = deriveRoomProperties(REAL_FLOORS, REAL_AREAS, {
      floorAssignments: { '22': 'prefix:bradet' },
      names: {},
    });
    expect(properties).toHaveLength(2);
    expect(properties.find((property) => property.origin === 'prefix')?.floorIds).toContain('22');
    expect(properties.find((property) => property.id === REMAINDER_PROPERTY_ID)?.floorIds).toEqual([
      'acasa_strada_lalelelor_12',
    ]);
  });

  it('lets the user name the remainder, and keeps the derived name alongside', () => {
    const properties = deriveRoomProperties(REAL_FLOORS, REAL_AREAS, {
      floorAssignments: {},
      names: { [REMAINDER_PROPERTY_ID]: 'Lalelelor 12' },
    });
    const remainder = properties.find((property) => property.id === REMAINDER_PROPERTY_ID);
    expect(remainder?.name).toBe('Lalelelor 12');
    expect(remainder?.derivedName).toBe('Etaj 9');
    expect(remainder?.needsName).toBe(false);
  });

  it('lets the user split a wrongly merged home into a property of their own', () => {
    const properties = deriveRoomProperties(REAL_FLOORS, REAL_AREAS, {
      floorAssignments: { '22': 'custom:1' },
      names: { 'custom:1': 'Depozit' },
    });
    expect(properties).toHaveLength(3);
    const custom = properties.find((property) => property.id === 'custom:1');
    expect(custom?.origin).toBe('custom');
    expect(custom?.name).toBe('Depozit');
    expect(custom?.areaIds).toEqual([]);
  });

  it('can split a single-property home the derivation refused to split', () => {
    const floors: PropertyFloorInput[] = [
      { floor_id: 'piano_terra', name: 'Piano terra' },
      { floor_id: 'primo_piano', name: 'Primo piano' },
    ];
    const properties = deriveRoomProperties(floors, [], {
      floorAssignments: { primo_piano: 'custom:1' },
      names: { 'custom:1': 'Casa al mare' },
    });
    expect(properties.map((property) => property.id)).toEqual([REMAINDER_PROPERTY_ID, 'custom:1']);
  });
});

describe('overrides housekeeping', () => {
  it('parses a stored document defensively', () => {
    expect(parseRoomPropertyOverrides(null)).toEqual({ floorAssignments: {}, names: {} });
    expect(parseRoomPropertyOverrides('nope')).toEqual({ floorAssignments: {}, names: {} });
    expect(
      parseRoomPropertyOverrides({
        floorAssignments: { a: 'prefix:x', b: 42, '': 'y' },
        names: { 'prefix:x': '  Casa  ', 'prefix:y': '   ' },
      }),
    ).toEqual({ floorAssignments: { a: 'prefix:x' }, names: { 'prefix:x': 'Casa' } });
  });

  it('drops assignments for floors that no longer exist', () => {
    const pruned = pruneRoomPropertyOverrides(
      { floorAssignments: { '22': 'prefix:bradet', ghost: 'custom:1' }, names: { 'custom:1': 'X' } },
      REAL_FLOORS,
    );
    expect(pruned.floorAssignments).toEqual({ '22': 'prefix:bradet' });
    expect(pruned.names).toEqual({});
  });

  it('allocates the first free custom id', () => {
    expect(nextCustomPropertyId([REMAINDER_PROPERTY_ID, 'prefix:bradet'])).toBe('custom:1');
    expect(nextCustomPropertyId(['custom:1', 'custom:3'])).toBe('custom:2');
  });

  it('falls back to the first property when the stored selection is gone', () => {
    const properties = deriveRoomProperties(REAL_FLOORS, REAL_AREAS);
    expect(resolveSelectedProperty(properties, 'custom:9')?.id).toBe(at(properties, 0).id);
    expect(resolveSelectedProperty(properties, null)?.id).toBe(at(properties, 0).id);
    expect(resolveSelectedProperty([], 'anything')).toBeNull();
  });
});
