/**
 * Detects when Home Assistant last started, so the interface can tell a state
 * that has genuinely been held from one that was merely restored on restart.
 *
 * WHY THIS EXISTS
 * ---------------
 * Every entity carries `last_changed`, and reading it costs nothing. It is also
 * the single biggest source of lies in a "how long has this been true" feature:
 * when Home Assistant restarts, every entity is re-created and `last_changed`
 * is stamped with the moment its integration finished loading. A light that has
 * been off for a week reports "off for 4 minutes" after a reboot.
 *
 * Measured on a live Raspberry Pi 5 install (779 entities, HA 2026.9.1) four
 * minutes after a restart, 96.8% of all entities carried a `last_changed`
 * inside the same 120-second window, and the three densest 2-second buckets
 * alone held 77% of them. That signature is what this module looks for.
 *
 * The signature does NOT decay as the install keeps running: an entity that
 * never changes keeps the restart timestamp forever, so the cluster stays
 * parked at the boot instant while busy entities drift out of it. Detection is
 * therefore as reliable on day seven as it is on minute four.
 */

export type HomeAssistantStartup = {
  /** First entity timestamp belonging to the start-up burst. */
  startedAtMs: number;
  /** Last entity timestamp belonging to it; integrations load progressively. */
  settledAtMs: number;
  /** How many entities were stamped inside the burst. */
  entityCount: number;
  /** Share of all entities inside the burst, 0..1. Reported for diagnostics. */
  share: number;
  /**
   * `uptime-entity` when an uptime/last-boot entity pinned the exact instant,
   * `state-cluster` when only the density signature was available.
   */
  source: 'uptime-entity' | 'state-cluster';
};

/**
 * Widest plausible spread between the first and the last entity to appear
 * during a boot. Large installs with slow integrations (cloud polling, Zigbee
 * coordinators) really do take minutes to settle.
 */
export const STARTUP_MAX_SPAN_MS = 180_000;

/** Resolution used to find the end of the burst. */
const STARTUP_BUCKET_MS = 5_000;

/**
 * A burst must hold at least this share of all entities. Well below the 96.8%
 * measured on a real install, so a home whose integrations load unusually
 * unevenly is still detected, yet far above ordinary traffic.
 */
const STARTUP_MIN_SHARE = 0.12;

/** Absolute floor, so a demo home with six entities never trips the detector. */
const STARTUP_MIN_ENTITIES = 12;

/**
 * How many consecutive empty buckets end the burst. Two buckets is ten seconds
 * of complete silence, which does not happen while integrations are still
 * registering entities.
 */
const STARTUP_QUIET_BUCKETS = 2;

/** Clock skew and rounding allowance when testing membership of the burst. */
const STARTUP_EDGE_TOLERANCE_MS = 1_500;

/** Entity ids that report the moment Home Assistant (or its host) came up. */
const UPTIME_ENTITY_PATTERN = /^sensor\.[a-z0-9_]*(?:uptime|last_boot|last_restart|last_started)/;

/**
 * The minimal shape this module needs. Deliberately structural rather than an
 * import of HaEntityState, so the detector can be unit-tested and reused
 * without dragging the dashboard entity model along.
 */
export type StartupProbeEntity = {
  rawAttributes?: Record<string, unknown>;
};

export type StartupProbeStates = Record<string, StartupProbeEntity | undefined>;

function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Home Assistant emits seconds in some payloads and milliseconds in others.
    return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Reads the `__last_changed` passthrough that services/haLive.ts attaches. */
export function readLastChangedMs(entity: StartupProbeEntity | undefined): number | undefined {
  return toEpochMs(entity?.rawAttributes?.__last_changed);
}

/**
 * Looks for an entity that states the boot instant outright. This is exact when
 * present, but most installs do not have the `uptime` integration enabled, so
 * it is an optimisation rather than the mechanism.
 */
function findUptimeInstant(states: StartupProbeStates, nowMs: number): number | undefined {
  let best: number | undefined;
  for (const [entityId, entity] of Object.entries(states)) {
    if (!UPTIME_ENTITY_PATTERN.test(entityId)) continue;
    const attributes = entity?.rawAttributes;
    if (!attributes || attributes.device_class !== 'timestamp') continue;
    const instant = toEpochMs((entity as { state?: unknown }).state);
    // A boot instant is in the past and, in practice, this side of a year ago.
    if (instant === undefined || instant > nowMs || nowMs - instant > 365 * 24 * 3600_000) {
      continue;
    }
    if (best === undefined || instant > best) best = instant;
  }
  return best;
}

/**
 * Finds the end of the burst by walking forward in fixed buckets from its first
 * entity and stopping after a run of silence. Using the observed end rather
 * than a flat window keeps a state that changed legitimately a minute after
 * boot from being written off as restored.
 */
function findBurstEnd(sortedMs: readonly number[], startIndex: number): number {
  // The only caller passes the index of an existing timestamp.
  const startedAtMs = sortedMs[startIndex]!;
  const hardLimit = startedAtMs + STARTUP_MAX_SPAN_MS;
  let settledAtMs = startedAtMs;
  let quietBuckets = 0;
  let index = startIndex;

  for (
    let bucketStart = startedAtMs;
    bucketStart <= hardLimit;
    bucketStart += STARTUP_BUCKET_MS
  ) {
    const bucketEnd = bucketStart + STARTUP_BUCKET_MS;
    let bucketCount = 0;
    let nextMs = sortedMs[index];
    while (nextMs !== undefined && nextMs < bucketEnd && nextMs <= hardLimit) {
      settledAtMs = nextMs;
      bucketCount += 1;
      index += 1;
      nextMs = sortedMs[index];
    }
    if (bucketCount > 0) {
      quietBuckets = 0;
      continue;
    }
    quietBuckets += 1;
    if (quietBuckets >= STARTUP_QUIET_BUCKETS) break;
  }

  return settledAtMs;
}

export type DetectStartupOptions = {
  /** Injected in tests; defaults to the wall clock. */
  nowMs?: number;
};

/**
 * Returns the detected start-up window, or null when the state map carries no
 * usable signature. Null is a legitimate answer: it means every duration should
 * be reported at face value, because nothing suggests a restart happened.
 */
export function detectHomeAssistantStartup(
  states: StartupProbeStates | null | undefined,
  options?: DetectStartupOptions,
): HomeAssistantStartup | null {
  if (!states) return null;
  const nowMs = options?.nowMs ?? Date.now();

  const timestamps: number[] = [];
  for (const entity of Object.values(states)) {
    const lastChangedMs = readLastChangedMs(entity);
    // A timestamp in the future is a clock problem, not a state change.
    if (lastChangedMs !== undefined && lastChangedMs <= nowMs + STARTUP_EDGE_TOLERANCE_MS) {
      timestamps.push(lastChangedMs);
    }
  }
  if (timestamps.length === 0) return null;
  timestamps.sort((first, second) => first - second);

  const threshold = Math.max(STARTUP_MIN_ENTITIES, timestamps.length * STARTUP_MIN_SHARE);

  // Densest window of STARTUP_MAX_SPAN_MS, resolved with two moving indices.
  let bestIndex = -1;
  let bestCount = 0;
  let end = 0;
  for (const [start, startMs] of timestamps.entries()) {
    if (end < start) end = start;
    while (end < timestamps.length && timestamps[end]! - startMs <= STARTUP_MAX_SPAN_MS) {
      end += 1;
    }
    const count = end - start;
    if (count > bestCount) {
      bestCount = count;
      bestIndex = start;
    }
  }

  const clusterStartMs = timestamps[bestIndex];
  if (clusterStartMs === undefined || bestCount < threshold) return null;

  const settledAtMs = findBurstEnd(timestamps, bestIndex);
  const uptimeInstant = findUptimeInstant(states, nowMs);

  // `bestCount` covers the whole search window, which can trail past the end of
  // the burst into ordinary traffic. What is reported is the burst itself.
  let burstCount = 0;
  for (const timestampMs of timestamps.slice(bestIndex)) {
    if (timestampMs > settledAtMs) break;
    burstCount += 1;
  }

  // Trust the uptime entity only when it corroborates the cluster; a stale or
  // unrelated sensor must not move the boundary somewhere the states deny.
  const corroborates =
    uptimeInstant !== undefined &&
    uptimeInstant <= settledAtMs + STARTUP_EDGE_TOLERANCE_MS &&
    clusterStartMs - uptimeInstant <= STARTUP_MAX_SPAN_MS;

  return {
    startedAtMs: corroborates ? Math.min(uptimeInstant, clusterStartMs) : clusterStartMs,
    settledAtMs,
    entityCount: burstCount,
    share: burstCount / timestamps.length,
    source: corroborates ? 'uptime-entity' : 'state-cluster',
  };
}

/**
 * True when a `last_changed` falls inside the start-up burst, which means the
 * state was restored rather than observed to change at that moment.
 */
export function isRestoredAtStartup(
  lastChangedMs: number | undefined,
  startup: HomeAssistantStartup | null | undefined,
): boolean {
  if (lastChangedMs === undefined || !startup) return false;
  return (
    lastChangedMs >= startup.startedAtMs - STARTUP_EDGE_TOLERANCE_MS &&
    lastChangedMs <= startup.settledAtMs + STARTUP_EDGE_TOLERANCE_MS
  );
}
