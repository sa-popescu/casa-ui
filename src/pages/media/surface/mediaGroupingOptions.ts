/**
 * Speaker groups, for a player's detail sheet: what the opened player can do
 * with the others (move the music, add a room, leave the group) and which
 * players it can do it with.
 */
import { OFFLINE_RANK_FROM, PLAYING_RANK_LIMIT } from './mediaActivityRank';
import type { MediaSurfaceGroup } from './mediaSurfaceGroup';
import type { MediaSurfaceModel } from './mediaSurfaceModel';

/**
 * What a player's detail can do with speaker groups. `join` is addressed to
 * the player that keeps the music and lists the ones that follow it, so:
 *
 * - move: the target joins, then the source leaves (the music changes room);
 * - add: the target joins, the source keeps playing;
 * - leave: the source leaves the group it is in.
 */
export type MediaGroupAction =
  | { kind: 'move'; source: string; target: string }
  | { kind: 'add'; source: string; target: string }
  | { kind: 'leave'; source: string };

export type MediaGroupTarget = {
  groupId: string;
  /** The entity that receives the music. */
  entityId: string;
  name: string;
  areaName?: string;
};

export type MediaGroupingOptions = {
  /** The entity that receives `join` and `unjoin` for the opened player. */
  source: string;
  isPlaying: boolean;
  /** Names of the players this one plays together with right now. */
  groupedWith: string[];
  isGrouped: boolean;
  /** Where the music can move or be added: only while it plays. */
  targets: MediaGroupTarget[];
};

/**
 * The grouping choices for the player behind `entityId`, or null when it
 * declared no GROUPING feature (or does not answer). Targets are the other
 * players that declared it, answer, are not already in the group, and come
 * from the same integration: Home Assistant only joins a Sonos to a Sonos.
 */
export function resolveMediaGroupingOptions(
  model: MediaSurfaceModel,
  entityId: string,
): MediaGroupingOptions | null {
  const group = model.groups.find((candidate) => candidate.entityIds.includes(entityId));
  const source = group?.targets.grouping;
  if (!group || !source || group.activityRank >= OFFLINE_RANK_FROM) return null;

  const members = new Set(group.groupMembers);
  const isMember = (candidate: MediaSurfaceGroup) =>
    candidate.entityIds.some((candidateId) => members.has(candidateId));
  const others = model.groups.filter((candidate) => candidate.id !== group.id);
  const joined = others.filter(isMember);
  // group_members lists the player itself too; anything beyond it is company.
  const isGrouped = [...members].some((memberId) => !group.entityIds.includes(memberId));
  const isPlaying = group.activityRank <= PLAYING_RANK_LIMIT;

  const targets = isPlaying
    ? others
        .filter(
          (candidate) =>
            Boolean(candidate.targets.grouping) &&
            candidate.activityRank < OFFLINE_RANK_FROM &&
            !isMember(candidate) &&
            (!group.groupingPlatform ||
              !candidate.groupingPlatform ||
              candidate.groupingPlatform === group.groupingPlatform),
        )
        .map((candidate) => ({
          groupId: candidate.id,
          entityId: candidate.targets.grouping as string,
          name: candidate.name,
          areaName: candidate.areaName,
        }))
        .sort((left, right) => left.name.localeCompare(right.name))
    : [];

  return {
    source,
    isPlaying,
    groupedWith: joined.map((candidate) => candidate.name),
    isGrouped,
    targets,
  };
}
