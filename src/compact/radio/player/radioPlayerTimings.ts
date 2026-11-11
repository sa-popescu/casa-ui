// How long the radio player waits for things, and the helper that cancels a
// wait kept in a ref.
import type { TimerRef } from './radioPlayerTypes';

// A stream that has not played after this many tries is not coming.
export const MAX_FIRST_CONNECT_ATTEMPTS = 3;
// No sound for this long while "waiting" means the stream is stuck.
export const STALL_TIMEOUT_MS = 12_000;
// This long without a hiccup and the next drop starts again from the quick retries.
export const STABLE_PLAYBACK_MS = 30_000;
// A Music Assistant player that is not playing by now did not take the station.
export const PLAYER_START_TIMEOUT_MS = 25_000;
// Asking again for logos still being fetched: every few seconds, a few times.
export const LOGO_REFRESH_MS = 5_000;
export const MAX_LOGO_REFRESHES = 6;
// A station list that never arrived is asked for again by itself (after 1,
// 2, 5 and 10 s); after that the Retry button is left to the user.
export const MAX_LIST_RETRIES = 4;
export const NOTICE_MS = 5_000;
// How often the sleep timer looks at the clock, and how often a fading
// player is sent a lower volume (each step is a service call).
export const SLEEP_TICK_MS = 500;
export const PLAYER_FADE_STEP_MS = 5_000;

export const clearTimer = (ref: TimerRef) => {
  if (ref.current !== null) {
    window.clearTimeout(ref.current);
    ref.current = null;
  }
};
