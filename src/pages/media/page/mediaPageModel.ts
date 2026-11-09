/**
 * The Media page's own decisions, as pure functions: whether its clock has
 * to run, which player it shows in large, and what could come to that player
 * from another one.
 */
import type { RadioPlayer } from '../../../compact/radio/radioModel';
import type { HaEntityStateMap } from '../../../types/ha';
import { normalizeMediaPlayerStateKey } from '../../../utils/mediaPlayerState';
import { musicEntityOf } from '../music/musicEntity';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

/**
 * Whether any media player plays right now. Positions only advance while
 * something is actually playing, so the page's clock runs only then.
 */
export function hasMediaPlayback(states: HaEntityStateMap) {
  return Object.entries(states).some(
    ([entityId, entity]) =>
      entityId.startsWith('media_player.') &&
      normalizeMediaPlayerStateKey(entity?.state ?? entity?.stateLabel) === 'playing',
  );
}

/** The player among `players` that holds `entityId`. */
export function groupOf(players: readonly MediaSurfaceGroup[], entityId: string | null | undefined) {
  return entityId ? players.find((group) => group.entityIds.includes(entityId)) : undefined;
}

/**
 * The one player the page shows: the one tapped on this visit, else the
 * remembered one while it plays, else whatever plays (this device first),
 * else the remembered one at rest.
 */
export function selectShownPlayer(
  players: readonly MediaSurfaceGroup[],
  {
    picked,
    choice,
    thisDevicePlayer,
  }: {
    /** The player tapped on this visit. */
    picked: string | null;
    /** The player remembered with the library's "Redă pe". */
    choice: string | null;
    /** This device's own Music Assistant player, once it is one. */
    thisDevicePlayer: string | null;
  },
): MediaSurfaceGroup | undefined {
  const chosen = groupOf(players, choice);
  const thisDeviceGroup = groupOf(players, thisDevicePlayer);
  return (
    groupOf(players, picked) ??
    (chosen?.isActive ? chosen : undefined) ??
    (thisDeviceGroup?.isActive ? thisDeviceGroup : undefined) ??
    players.find((group) => group.isActive) ??
    chosen ??
    thisDeviceGroup ??
    players[0]
  );
}

/**
 * What could come to the player shown: the music of another Music Assistant
 * player, when the one shown is one too and rests.
 */
export function resolveMoveSource({
  selected,
  activeGroups,
  musicPlayers,
  showsRadio,
}: {
  selected: MediaSurfaceGroup | undefined;
  activeGroups: readonly MediaSurfaceGroup[];
  musicPlayers: readonly RadioPlayer[];
  /** The radio this device plays leads the page: nothing is offered then. */
  showsRadio: boolean;
}): MediaSurfaceGroup | undefined {
  const selectedMusic = musicEntityOf(selected, musicPlayers);
  return !showsRadio && selected && !selected.isActive && selectedMusic
    ? activeGroups.find((group) => group !== selected && musicEntityOf(group, musicPlayers) !== null)
    : undefined;
}
