import type { HaArea } from '../../hooks/useHaLiveConnection';

// Words an area's name or alias uses when it is outside the house, in the four
// languages of the app. Matched as whole words on text without diacritics.
const OUTDOOR_WORDS = [
  'garden', 'yard', 'backyard', 'front yard', 'patio', 'terrace', 'balcony', 'porch', 'deck', 'outdoor', 'outdoors',
  'outside', 'exterior', 'courtyard', 'driveway', 'lawn', 'pool',
  'giardino', 'cortile', 'terrazzo', 'terrazza', 'balcone', 'esterno', 'portico', 'piscina', 'orto',
  'jardin', 'cour', 'terrasse', 'balcon', 'exterieur', 'piscine',
  'gradina', 'curte', 'terasa', 'afara', 'foisor', 'pridvor',
];

// Home Assistant icons that only an outdoor area would pick.
const OUTDOOR_ICONS = new Set([
  'mdi:tree', 'mdi:tree-outline', 'mdi:pine-tree', 'mdi:palm-tree', 'mdi:flower', 'mdi:flower-outline', 'mdi:sprout',
  'mdi:grass', 'mdi:balcony', 'mdi:greenhouse', 'mdi:grill', 'mdi:grill-outline', 'mdi:pool', 'mdi:fence',
  'mdi:gate', 'mdi:nature', 'mdi:nature-people', 'mdi:outdoor-lamp', 'mdi:home-roof', 'mdi:table-picnic',
]);

function fold(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Whether an area is outside the house: a garden, a terrace, a balcony. Its
// temperature and humidity are the weather, not the home's, so they stay out
// of the indoor average.
export function isOutdoorArea(area: Pick<HaArea, 'name' | 'aliases' | 'icon'> | undefined): boolean {
  if (!area) return false;
  if (area.icon && OUTDOOR_ICONS.has(area.icon)) return true;
  const texts = [area.name, ...(area.aliases ?? [])].map((text) => ` ${fold(text ?? '')} `);
  return texts.some((text) => OUTDOOR_WORDS.some((word) => text.includes(` ${word} `)));
}
