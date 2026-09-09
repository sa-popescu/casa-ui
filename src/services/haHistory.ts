/**
 * Fetches `history/history_during_period` for a single entity and keeps the
 * answer around, so a room full of sensors does not turn into a room full of
 * requests.
 *
 * THE BUDGET
 * ----------
 * This runs against a Raspberry Pi serving a phone over the panel bridge, and
 * every request is a recorder query. Three rules keep it honest:
 *
 *   - nothing is fetched until the user expands a tile (see hooks/useEntityHistory);
 *   - an entity's window is cached for HISTORY_CACHE_TTL_MS and shared across
 *     every component asking for it;
 *   - concurrent asks for the same entity share one in-flight promise, so
 *     twenty tiles expanding at once still issue at most one request each, and
 *     re-expanding the same tile inside the TTL issues none.
 *
 * `minimal_response` and `no_attributes` are both on: a chart needs the state
 * and the timestamp, and nothing else. That is what keeps the payload small
 * enough to be worth caching.
 */

import { isRecordObject } from '../components/dashboard/mainboard/mainBoardValueUtils';

/** Default look-back for a sensor chart. */
export const HISTORY_DEFAULT_WINDOW_HOURS = 24;

/** Hard ceiling, whatever a caller asks for. */
export const HISTORY_MAX_WINDOW_HOURS = 168;

/** A phone-sized chart cannot show more than this, so more is wasted work. */
export const HISTORY_MAX_POINTS = 240;

/** How long a fetched window is reused. */
export const HISTORY_CACHE_TTL_MS = 5 * 60_000;

/** Entities kept in the cache before the oldest are evicted. */
const HISTORY_CACHE_MAX_ENTRIES = 40;

export type HistoryPoint = {
  timestampMs: number;
  value: number;
};

export type HistoryStatus =
  /** Points were returned. */
  | 'ready'
  /** The recorder answered and had nothing for this entity. */
  | 'empty'
  /** The request itself failed, or the bridge refused it. */
  | 'unavailable';

export type HistoryResult = {
  status: HistoryStatus;
  points: HistoryPoint[];
  fetchedAtMs: number;
};

export type HaApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

function toTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const numeric = Number(value.trim());
  if (Number.isFinite(numeric)) return toTimestampMs(numeric);
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toNumericState(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  // 'unknown' and 'unavailable' are states, not readings, and must not be
  // charted as a zero. Dropping them leaves a gap, which is the truth.
  if (!trimmed || trimmed === 'unknown' || trimmed === 'unavailable') return undefined;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Evenly drops points until at most `maxPoints` remain, always keeping the
 * first and the last so the chart still spans the requested window.
 */
export function downsampleHistory(
  points: readonly HistoryPoint[],
  maxPoints = HISTORY_MAX_POINTS,
): HistoryPoint[] {
  if (points.length <= maxPoints || maxPoints < 2) return [...points];
  const step = (points.length - 1) / (maxPoints - 1);
  const sampled: HistoryPoint[] = [];
  for (let index = 0; index < maxPoints; index += 1) {
    sampled.push(points[Math.round(index * step)]);
  }
  return sampled;
}

/**
 * Home Assistant returns either an array of per-entity arrays (REST and older
 * websocket builds) or an object keyed by entity id (current websocket). Both
 * shapes are handled, because the bridge may sit in front of either.
 */
export function parseHistoryPoints(payload: unknown, entityId: string): HistoryPoint[] {
  let rows: unknown[] = [];
  if (Array.isArray(payload)) {
    const flat = payload.length === 1 && Array.isArray(payload[0]) ? payload[0] : payload;
    rows = Array.isArray(flat) ? flat : [];
  } else if (isRecordObject(payload)) {
    const series = payload[entityId];
    rows = Array.isArray(series) ? series : [];
  }

  const points: HistoryPoint[] = [];
  for (const row of rows) {
    if (!isRecordObject(row)) continue;
    // `lu`/`s` is the compact websocket form; `last_updated`/`state` the verbose one.
    const timestampMs = toTimestampMs(row.lu ?? row.last_updated ?? row.last_changed);
    const value = toNumericState(row.s ?? row.state);
    if (timestampMs === undefined || value === undefined) continue;
    points.push({ timestampMs, value });
  }
  points.sort((first, second) => first.timestampMs - second.timestampMs);
  return downsampleHistory(points);
}

type CacheEntry = {
  expiresAt: number;
  /** Present while a request is in flight, so concurrent asks share it. */
  pending?: Promise<HistoryResult>;
  value?: HistoryResult;
};

const historyCache = new Map<string, CacheEntry>();

function cacheKey(entityId: string, windowHours: number) {
  return `${entityId}|${windowHours}`;
}

function evictIfNeeded() {
  while (historyCache.size > HISTORY_CACHE_MAX_ENTRIES) {
    const oldestKey = historyCache.keys().next().value;
    if (oldestKey === undefined) break;
    historyCache.delete(oldestKey);
  }
}

/** Exported for tests and for the settings screen's "reload" affordance. */
export function clearHistoryCache() {
  historyCache.clear();
}

export type FetchHistoryOptions = {
  windowHours?: number;
  nowMs?: number;
  /** Bypasses the cache for an explicit user-driven refresh. */
  force?: boolean;
};

/**
 * Returns one entity's recent history, from cache when it is still fresh.
 *
 * An `empty` result is cached exactly like a populated one. That is deliberate:
 * an entity excluded from the recorder returns nothing every single time, and
 * re-asking every few seconds would be the worst case this cache exists to
 * prevent.
 */
export async function fetchEntityHistory(
  callApi: HaApiCaller,
  entityId: string,
  options?: FetchHistoryOptions,
): Promise<HistoryResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const windowHours = Math.min(
    HISTORY_MAX_WINDOW_HOURS,
    Math.max(1, options?.windowHours ?? HISTORY_DEFAULT_WINDOW_HOURS),
  );
  const key = cacheKey(entityId, windowHours);
  const cached = historyCache.get(key);

  if (!options?.force && cached) {
    if (cached.pending) return cached.pending;
    if (cached.value && cached.expiresAt > nowMs) return cached.value;
  }

  const startTime = new Date(nowMs - windowHours * 3600_000).toISOString();
  const endTime = new Date(nowMs).toISOString();

  const pending = (async (): Promise<HistoryResult> => {
    let payload: unknown = null;
    try {
      payload = await callApi(
        {
          type: 'history/history_during_period',
          start_time: startTime,
          end_time: endTime,
          entity_ids: [entityId],
          include_start_time_state: true,
          significant_changes_only: false,
          minimal_response: true,
          no_attributes: true,
        },
        { reportError: false },
      );
    } catch {
      payload = null;
    }

    if (payload === null || payload === undefined) {
      // A failed request is not cached: the next expand should try again.
      historyCache.delete(key);
      return { status: 'unavailable', points: [], fetchedAtMs: nowMs };
    }

    const points = parseHistoryPoints(payload, entityId);
    const result: HistoryResult = {
      status: points.length > 0 ? 'ready' : 'empty',
      points,
      fetchedAtMs: nowMs,
    };
    historyCache.set(key, { expiresAt: nowMs + HISTORY_CACHE_TTL_MS, value: result });
    evictIfNeeded();
    return result;
  })();

  historyCache.set(key, { expiresAt: nowMs + HISTORY_CACHE_TTL_MS, pending });
  return pending;
}
