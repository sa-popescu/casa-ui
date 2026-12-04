// How the latency sparkline joins what Home Assistant recorded with the
// readings Casa UI sees live. No React here, so it can be tested alone.

/** A history answer with fewer than two readings is asked again after this long. */
export const LATENCY_HISTORY_RETRY_MS = 5 * 60 * 1000;

/** The most live readings kept per sensor; the sparkline draws the last 24. */
export const MAX_LIVE_LATENCY_SAMPLES = 24;

/**
 * Adds a live reading to the end, unless it repeats the last one (the same
 * state seen again on a re-render). Returns the same array when nothing changed.
 */
export function appendLiveLatencySample(samples: number[], ms: number): number[] {
  if (!Number.isFinite(ms) || samples[samples.length - 1] === ms) {
    return samples;
  }
  return [...samples, ms].slice(-MAX_LIVE_LATENCY_SAMPLES);
}

/**
 * The recorded readings followed by the live ones. The live list starts with
 * the reading on screen when the page opened, which the recorded history
 * already ends with, so that one is not drawn twice.
 */
export function mergeLatencyHistory(recorded: number[], live: number[]): number[] {
  if (live.length === 0) {
    return recorded;
  }
  const fresh = recorded.length > 0 && recorded[recorded.length - 1] === live[0] ? live.slice(1) : live;
  return [...recorded, ...fresh];
}
