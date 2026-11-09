/**
 * What a card made of several entities can do, and which of its entities
 * receives each command.
 */
import { MEDIA_FEATURE_GROUPING, type MediaCardCapabilities, type MediaCardModel } from '../../../components/widgets/mediaCardModel';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { resolveActivityRank } from './mediaActivityRank';

/** Every control the page can offer, and the entity that has to receive it. */
export type MediaCommandTargets = {
  playback?: string;
  previous?: string;
  next?: string;
  seek?: string;
  volume?: string;
  mute?: string;
  power?: string;
  source?: string;
  shuffle?: string;
  repeat?: string;
  stop?: string;
  /** Only ever set from a declared GROUPING feature bit, never inferred. */
  grouping?: string;
};

function readSupportedFeatures(entity: HaEntityState | undefined) {
  const raw = entity?.supportedFeatures ?? entity?.rawAttributes?.supported_features;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.round(raw));
}

/**
 * Grouping is the one capability read strictly from the declared feature mask.
 * The rest of the app optimistically assumes a control exists when an
 * integration publishes no mask at all, which is fine for a play button that
 * simply fails, but "send this to the kitchen" must not be offered to a player
 * that never claimed it.
 */
function declaresGrouping(entity: HaEntityState | undefined) {
  const features = readSupportedFeatures(entity);
  return features !== undefined && (features & MEDIA_FEATURE_GROUPING) !== 0;
}

const CAPABILITY_FLAGS = [
  'canPlay',
  'canPause',
  'canTogglePlayback',
  'canSeek',
  'canPreviousTrack',
  'canNextTrack',
  'canSetVolume',
  'canMute',
  'canStepVolume',
  'canTurnOn',
  'canTurnOff',
  'canPlayMedia',
  'canSelectSource',
  'canStop',
  'canClearPlaylist',
  'canShuffle',
  'canSelectSoundMode',
  'canBrowseMedia',
  'canRepeat',
  'canGroup',
  'canAnnounce',
  'canEnqueue',
  'canSearchMedia',
] as const satisfies readonly (keyof MediaCardCapabilities)[];

/**
 * A merged card offers the union of what its members can do, because the user
 * sees one screen and expects one set of controls. Which entity receives each
 * command is resolved separately, in `resolveCommandTargets`.
 */
export function mergeMediaCapabilities(members: readonly MediaCardModel[]): MediaCardCapabilities {
  const [first, ...others] = members;
  if (!first) throw new Error('A media card merges at least one member');
  const merged = { ...first.capabilities };
  others.forEach((member) => {
    CAPABILITY_FLAGS.forEach((flag) => {
      merged[flag] = merged[flag] || member.capabilities[flag];
    });
  });
  merged.hasKnownFeatureMask = members.some((member) => member.capabilities.hasKnownFeatureMask);
  const masks = members
    .map((member) => member.capabilities.supportedFeatures)
    .filter((mask): mask is number => typeof mask === 'number');
  merged.supportedFeatures = masks.length
    ? masks.reduce((accumulator, mask) => accumulator | mask, 0)
    : undefined;
  return merged;
}

/**
 * Picks the member each command is sent to. Preference order:
 * the member that is actually playing, then the one that declared the
 * capability rather than having it inferred, then the richer feature mask,
 * then the entity id so the choice never flickers between renders.
 */
function pickTarget(
  members: readonly MediaCardModel[],
  supports: (member: MediaCardModel) => boolean,
) {
  const candidates = members.filter(supports);
  if (candidates.length === 0) return undefined;
  const best = [...candidates].sort((left, right) => {
    const activity = resolveActivityRank(left.state) - resolveActivityRank(right.state);
    if (activity !== 0) return activity;
    const declared =
      Number(right.capabilities.hasKnownFeatureMask) - Number(left.capabilities.hasKnownFeatureMask);
    if (declared !== 0) return declared;
    const mask = (right.capabilities.supportedFeatures ?? 0) - (left.capabilities.supportedFeatures ?? 0);
    if (mask !== 0) return mask;
    return left.entityId.localeCompare(right.entityId);
  })[0];
  return best?.entityId;
}

export function resolveCommandTargets(
  members: readonly MediaCardModel[],
  states: HaEntityStateMap,
): MediaCommandTargets {
  return {
    playback: pickTarget(members, (member) => member.capabilities.canTogglePlayback),
    previous: pickTarget(members, (member) => member.capabilities.canPreviousTrack),
    next: pickTarget(members, (member) => member.capabilities.canNextTrack),
    seek: pickTarget(members, (member) => member.capabilities.canSeek && (member.metadata.duration ?? 0) > 0),
    volume: pickTarget(members, (member) => member.capabilities.canSetVolume),
    mute: pickTarget(members, (member) => member.capabilities.canMute),
    power: pickTarget(members, (member) => member.capabilities.canTurnOn || member.capabilities.canTurnOff),
    source: pickTarget(members, (member) => member.metadata.sourceList.length > 0),
    shuffle: pickTarget(members, (member) => member.capabilities.canShuffle),
    repeat: pickTarget(members, (member) => member.capabilities.canRepeat),
    stop: pickTarget(members, (member) => member.capabilities.canStop),
    grouping: pickTarget(members, (member) => declaresGrouping(states[member.entityId])),
  };
}
