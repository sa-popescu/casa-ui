import { Building2, Car, House, HousePlus, Layers, MapPinHouse, Rows2, Rows3, Warehouse, type LucideIcon } from 'lucide-react';

// A floor as the floor registry describes it.
export type FloorIconSource = {
  name: string;
  aliases?: string[];
  level?: number | null;
};

// Floor names in the languages the app speaks. Matched without diacritics, so
// "mansardă" and "mansarda" are the same word.
const GARAGE_WORDS = ['garage', 'box', 'parcheggio', 'autorimessa', 'garaj', 'parcare', 'parking'];
const BASEMENT_WORDS = ['seminterrato', 'cantina', 'taverna', 'interrato', 'sotterraneo', 'subsol', 'demisol', 'beci', 'pivnita', 'basement', 'cellar', 'sous sol', 'cave'];
const OUTDOOR_WORDS = ['giardino', 'esterno', 'terrazzo', 'terrazza', 'outdoor', 'garden', 'gradina', 'curte', 'terasa', 'exterior', 'balcon', 'jardin'];
const ATTIC_WORDS = ['mansarda', 'attico', 'soffitta', 'attic', 'loft', 'grenier', 'combles'];
// Short words that only mean a floor as a word of their own ("pod" is inside other words).
const ATTIC_TOKENS = ['pod'];

const GROUND_TOKENS = ['pt', 'p0', 'parter'];
const GROUND_WORDS = ['piano terra', 'terra', 'ground floor', 'livello 0', 'rez de chaussee', 'parterul'];
const FIRST_TOKENS = ['p1', 'primo', 'first', 'intai'];
const FIRST_WORDS = ['piano primo', 'primo piano', 'livello 1', 'primul etaj', 'etajul intai', 'premier etage'];
const SECOND_TOKENS = ['p2', 'secondo', 'second', 'doilea'];
const SECOND_WORDS = ['piano secondo', 'secondo piano', 'livello 2', 'etajul doi', 'al doilea etaj', 'deuxieme etage'];
const UPPER_TOKENS = ['p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'terzo', 'quarto', 'quinto', 'sesto', 'treilea', 'patrulea'];
const UPPER_WORDS = ['terzo piano', 'quarto piano', 'quinto piano', 'livello 3', 'livello 4'];

export function normalizeFloorText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function includesAny(text: string, words: readonly string[]) {
  return words.some((word) => text.includes(word));
}

function hasAnyToken(text: string, tokens: readonly string[]) {
  const padded = ` ${text} `;
  return tokens.some((token) => padded.includes(` ${token} `));
}

// "Etaj 9", "etajul 2", "nivel 1", "piano 3": the number the name carries.
function levelFromName(text: string): number | null {
  const match = text.match(/\b(?:etaj|etajul|nivel|nivelul|piano|livello|level|floor|etage)\s*(\d{1,2})\b/);
  return match ? Number(match[1]) : null;
}

function iconForLevel(level: number): LucideIcon {
  if (level < 0) return Warehouse;
  if (level === 0) return House;
  if (level === 1) return Rows2;
  if (level === 2) return Rows3;
  return Building2;
}

// The icon for a floor: what its name says it is first (a garage, a cellar, a
// garden, an attic), then its level, then the level its name spells out.
export function getFloorIcon(floor: FloorIconSource | undefined): LucideIcon {
  if (!floor) return Layers;
  const text = normalizeFloorText([floor.name, ...(floor.aliases ?? [])].join(' '));

  if (includesAny(text, GARAGE_WORDS)) return Car;
  if (includesAny(text, BASEMENT_WORDS)) return Warehouse;
  if (includesAny(text, OUTDOOR_WORDS)) return MapPinHouse;
  if (includesAny(text, ATTIC_WORDS) || hasAnyToken(text, ATTIC_TOKENS)) return HousePlus;

  if (typeof floor.level === 'number') return iconForLevel(floor.level);

  const namedLevel = levelFromName(text);
  if (namedLevel !== null) return iconForLevel(namedLevel);
  if (hasAnyToken(text, GROUND_TOKENS) || includesAny(text, GROUND_WORDS)) return House;
  if (hasAnyToken(text, FIRST_TOKENS) || includesAny(text, FIRST_WORDS)) return Rows2;
  if (hasAnyToken(text, SECOND_TOKENS) || includesAny(text, SECOND_WORDS)) return Rows3;
  if (hasAnyToken(text, UPPER_TOKENS) || includesAny(text, UPPER_WORDS)) return Building2;
  return House;
}
