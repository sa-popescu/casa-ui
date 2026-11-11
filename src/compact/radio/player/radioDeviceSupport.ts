// What this browser lets a page do with its own audio: set the volume, and
// show on the lock screen.

// iOS keeps a page's audio at full volume (the buttons on the side set it)
// and reads back 1 whatever is set, so a slider there would do nothing.
export function detectAdjustableVolume() {
  if (typeof Audio === 'undefined') return false;
  try {
    const probe = new Audio();
    probe.volume = 0.5;
    return Math.abs(probe.volume - 0.5) < 0.01;
  } catch {
    return false;
  }
}

export const hasMediaSession = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator;
