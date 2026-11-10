// The rules that thin out a room's controls once they are sorted: a light
// group stands for its bulbs, one media card for each room, a few run tiles.
import type { Candidate, DashboardGeneratorInput } from './generatorTypes';
import { MAX_ACTION_CARDS_PER_ROOM } from './roomLimits';

/**
 * A light group whose members all sit in this room stands for them: one card
 * that switches every bulb, instead of the group and each bulb side by side.
 * A group that reaches into another room is left alone, because dropping its
 * members here would take away cards this room has no other way to show.
 */
export function dropMembersCoveredByGroups(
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
export function keepOneMediaCard(controls: Candidate[], states: DashboardGeneratorInput['states']): Candidate[] {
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
export function keepFewActions(controls: Candidate[]): Candidate[] {
  let kept = 0;
  return controls.filter((candidate) => {
    if (candidate.kind !== 'action') return true;
    kept += 1;
    return kept <= MAX_ACTION_CARDS_PER_ROOM;
  });
}
