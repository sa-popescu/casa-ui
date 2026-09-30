import type { MockEntityState } from '../../../types/ha';

/**
 * Whether a switch turns a lamp on and off (an LED strip on a smart plug):
 * its icon or its name says so. A plug with a kettle or a litter box on it is
 * not one. Kept apart and cached per state object, since Home's state
 * selection asks it on every update.
 */

// Material Design icons Home Assistant gives lamps, bulbs and strips.
const LIGHT_ICON = /^mdi:(lightbulb|lamp|lamps|ceiling-light|floor-lamp|desk-lamp|led-strip|string-lights|wall-sconce|chandelier|track-light|light-recessed|outdoor-lamp|coach-lamp|lava-lamp|globe-light|spotlight|light-flood|light-switch)/;

// Words for a lamp in the four languages, matched as whole words once accents
// are dropped. A bare "LED" is left out: it is as often a device's indicator.
const LIGHT_WORDS = new RegExp(
  [
    'lights?', 'lamps?', 'led ?strips?', 'lightstrip',
    'lumina', 'lumini', 'luminile', 'luminita', 'bec', 'becuri', 'becul', 'lampa', 'lampi', 'veioza', 'candelabru', 'banda led', 'spot', 'spoturi',
    'luce', 'luci', 'lampada', 'lampade', 'lampadario', 'faretto', 'faretti',
    'lumiere', 'lumieres', 'lampe', 'lampes', 'lustre', 'plafonnier', 'applique', 'guirlande',
  ].map((word) => `(?:^|[^a-z0-9])${word}(?:$|[^a-z0-9])`).join('|'),
);

function plain(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const verdicts = new WeakMap<MockEntityState, boolean>();

function judge(entityId: string, entity: MockEntityState | undefined, title?: string): boolean {
  const icon = entity?.rawAttributes?.icon;
  if (typeof icon === 'string' && LIGHT_ICON.test(icon)) return true;
  const friendly = entity?.rawAttributes?.friendly_name;
  const names = [title ?? '', typeof friendly === 'string' ? friendly : '', entityId.slice(entityId.indexOf('.') + 1).replace(/_/g, ' ')];
  return names.some((name) => name && LIGHT_WORDS.test(plain(name)));
}

/** A switch entity that drives a lamp. `title` is a card's own name for it. */
export function isLightLikeEntity(entityId: string, entity: MockEntityState | undefined, title?: string): boolean {
  if (!entityId.startsWith('switch.')) return false;
  // A card's own name is asked about apart; the entity alone is cached.
  if (title || !entity) return judge(entityId, entity, title);
  const known = verdicts.get(entity);
  if (known !== undefined) return known;
  const verdict = judge(entityId, entity);
  verdicts.set(entity, verdict);
  return verdict;
}
