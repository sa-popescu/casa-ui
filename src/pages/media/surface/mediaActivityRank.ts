/**
 * How audible a player is, as a rank: the order the Media page leads with,
 * and the thresholds that call a player active, playing or unreachable.
 */

/**
 * Playback states, best first. The page leads with what is audible right now,
 * so anything idle, off or unreachable sorts to the bottom and never becomes
 * the headline.
 */
const ACTIVITY_RANK = {
  playing: 0,
  buffering: 1,
  paused: 2,
  on: 3,
  idle: 4,
  off: 5,
  unknown: 6,
  unavailable: 7,
};

/** The same ranks, read by a state string that may be none of the above. */
const ACTIVITY_RANK_BY_STATE: Readonly<Record<string, number>> = ACTIVITY_RANK;

export const ACTIVE_RANK_LIMIT = ACTIVITY_RANK.paused;

/** From this rank on a player does not answer: its state is unknown or unavailable. */
export const OFFLINE_RANK_FROM = ACTIVITY_RANK.unknown;

export const PLAYING_RANK_LIMIT = ACTIVITY_RANK.buffering;

export function resolveActivityRank(state: string) {
  const rank = ACTIVITY_RANK_BY_STATE[state];
  return rank === undefined ? ACTIVITY_RANK.unknown : rank;
}
