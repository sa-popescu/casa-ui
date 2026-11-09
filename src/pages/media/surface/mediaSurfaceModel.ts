/**
 * Turns the raw `media_player` entities into the model the Media page renders.
 *
 * The hard part is deduplication, in `mediaDeduplication.ts`: which entities
 * are one physical player. This module builds one card per player from those
 * decisions (`mediaSurfaceGroup.ts`), sorts the cards, and sets apart what the
 * page shows as playing, lists in its rooms and names as unreachable.
 */
import type { AppLocale } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { OFFLINE_RANK_FROM } from './mediaActivityRank';
import { mergeDrivenPlayers, resolveMediaDeduplicationKeys, type MediaDeduplicationDecision } from './mediaDeduplication';
import { buildGroup, type MediaSurfaceGroup } from './mediaSurfaceGroup';

export const MEDIA_PLAYER_ENTITY_PREFIX = 'media_player.';

export type MediaAreaSection = {
  areaId: string | null;
  areaName: string | null;
  groups: MediaSurfaceGroup[];
};

export type MediaSurfaceModel = {
  groups: MediaSurfaceGroup[];
  activeGroups: MediaSurfaceGroup[];
  /**
   * The players the page can show and choose between: the ones that answer,
   * without a streaming account's entity unless it plays something no player
   * in the house does.
   */
  players: MediaSurfaceGroup[];
  areaSections: MediaAreaSection[];
  /** Players Home Assistant cannot reach, kept out of the rooms. */
  offlineGroups: MediaSurfaceGroup[];
  playerCount: number;
  cardCount: number;
  activeCount: number;
  hasAnyPlayer: boolean;
};

export type MediaSurfaceInput = {
  states: HaEntityStateMap;
  entityRegistry?: readonly HaEntityRegistryEntry[];
  deviceRegistry?: readonly HaDeviceRegistryEntry[];
  areas?: readonly HaArea[];
  nowMs?: number;
  locale?: AppLocale;
};

export function collectMediaPlayerEntityIds(states: HaEntityStateMap) {
  return Object.keys(states)
    .filter((entityId) => entityId.startsWith(MEDIA_PLAYER_ENTITY_PREFIX))
    .sort();
}

// A streaming account's own entity (Spotify's) repeats what one of the
// players plays: the player comes first, the account after it.
const ACCOUNT_PLATFORMS = new Set(['spotify']);

function isAccountMirror(group: MediaSurfaceGroup) {
  return group.integrations.length > 0 && group.integrations.every((platform) => ACCOUNT_PLATFORMS.has(platform));
}

// "Hanging Around (1996 Remaster)" and "Hanging Around - 1996 Remaster" are one track.
function titleKey(group: MediaSurfaceGroup) {
  return (group.primary.metadata.title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * The account entities that only repeat what a player in the house holds: the
 * same track, on a player's card already, playing or stopped (the account
 * goes on saying "playing" for a while after the player stopped, and cannot
 * be told to play). They leave "now playing" for the list of other players.
 */
function resolveRepeatedAccounts(groups: readonly MediaSurfaceGroup[]) {
  const playing = new Set(
    groups
      .filter((group) => group.activityRank < OFFLINE_RANK_FROM && !isAccountMirror(group))
      .map(titleKey)
      .filter(Boolean),
  );
  return new Set(
    groups.filter((group) => group.isActive && isAccountMirror(group) && playing.has(titleKey(group))).map((group) => group.id),
  );
}

function compareGroups(left: MediaSurfaceGroup, right: MediaSurfaceGroup) {
  if (left.activityRank !== right.activityRank) return left.activityRank - right.activityRank;
  const mirror = Number(isAccountMirror(left)) - Number(isAccountMirror(right));
  if (mirror !== 0) return mirror;
  return left.name.localeCompare(right.name);
}

export function buildMediaSurfaceModel({
  states,
  entityRegistry = [],
  deviceRegistry = [],
  areas = [],
  nowMs = Date.now(),
  locale,
}: MediaSurfaceInput): MediaSurfaceModel {
  const entityRegistryById = new Map(entityRegistry.map((entry) => [entry.entityId, entry] as const));
  // A player Home Assistant hides (the parts behind a universal media player,
  // say) is not listed here either.
  const entityIds = collectMediaPlayerEntityIds(states).filter((entityId) => {
    const entry = entityRegistryById.get(entityId);
    return !entry?.hiddenBy && !entry?.disabledBy;
  });
  const deviceRegistryById = new Map(deviceRegistry.map((entry) => [entry.id, entry] as const));
  const areaNameById = new Map(areas.map((area) => [area.area_id, area.name] as const));

  const decisions = mergeDrivenPlayers(
    resolveMediaDeduplicationKeys(entityIds, entityRegistry, deviceRegistry),
    states,
    entityRegistryById,
  );
  const decisionsByKey = new Map<string, MediaDeduplicationDecision[]>();
  decisions.forEach((decision) => {
    const bucket = decisionsByKey.get(decision.key);
    if (bucket) {
      bucket.push(decision);
      return;
    }
    decisionsByKey.set(decision.key, [decision]);
  });

  const groups = [...decisionsByKey.entries()]
    .map(([key, keyDecisions]) =>
      buildGroup({
        key,
        decisions: keyDecisions,
        states,
        entityRegistryById,
        deviceRegistryById,
        areaNameById,
        nowMs,
        locale,
      }),
    )
    .sort(compareGroups);

  const repeatedAccounts = resolveRepeatedAccounts(groups);
  const offlineGroups = groups.filter((group) => group.activityRank >= OFFLINE_RANK_FROM);
  const areaSections: MediaAreaSection[] = [];
  const sectionIndexByKey = new Map<string, number>();
  groups.forEach((group) => {
    // A player that does not answer is listed once at the end of the page
    // instead of taking a full card with controls in its room, and one that
    // plays already has its card under "Now playing".
    if (group.activityRank >= OFFLINE_RANK_FROM || (group.isActive && !repeatedAccounts.has(group.id))) return;
    const sectionKey = group.areaId ?? '';
    const existingIndex = sectionIndexByKey.get(sectionKey);
    const existingSection = existingIndex === undefined ? undefined : areaSections[existingIndex];
    if (existingSection) {
      existingSection.groups.push(group);
      return;
    }
    sectionIndexByKey.set(sectionKey, areaSections.length);
    areaSections.push({
      areaId: group.areaId ?? null,
      areaName: group.areaId ? group.areaName ?? group.areaId : null,
      groups: [group],
    });
  });

  // Named areas first, alphabetically; the players with no area close the page.
  areaSections.sort((left, right) => {
    if (left.areaId === null) return right.areaId === null ? 0 : 1;
    if (right.areaId === null) return -1;
    return (left.areaName ?? '').localeCompare(right.areaName ?? '');
  });

  const activeGroups = groups.filter((group) => group.isActive && !repeatedAccounts.has(group.id));

  const players = groups.filter(
    (group) =>
      group.activityRank < OFFLINE_RANK_FROM &&
      (!isAccountMirror(group) || (group.isActive && !repeatedAccounts.has(group.id))),
  );

  return {
    groups,
    activeGroups,
    players,
    areaSections,
    offlineGroups,
    playerCount: entityIds.length,
    cardCount: groups.length,
    activeCount: activeGroups.length,
    hasAnyPlayer: entityIds.length > 0,
  };
}
