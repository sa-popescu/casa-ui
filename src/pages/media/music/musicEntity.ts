/**
 * The Music Assistant player behind a card of the Media page, when it has one.
 */
import type { RadioPlayer } from '../../../compact/radio/radioModel';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

/** The group's entity that Music Assistant lists as one of its players, or null. */
export function musicEntityOf(group: MediaSurfaceGroup | undefined, musicPlayers: readonly RadioPlayer[]) {
  return group?.entityIds.find((entityId) => musicPlayers.some((player) => player.entityId === entityId)) ?? null;
}
