/**
 * Reads `logbook/get_events` and turns it into a list the activity view can
 * render. The transport is the same `callApi` every other Home Assistant
 * request in this app goes through; nothing here opens a second channel.
 *
 * THE WEBSOCKET PAYLOAD IS NOT THE REST PAYLOAD
 * ---------------------------------------------
 * Captured from a live install (HA 2026.9.1) and confirmed against
 * `homeassistant/components/logbook/websocket_api.py`, which builds its
 * EventProcessor with `timestamp=True, include_entity_name=False`:
 *
 *   - `when` is a float of epoch SECONDS, not the ISO string REST returns.
 *   - there is NO `name` on a state-change row. The REST endpoint sends one;
 *     the websocket deliberately does not, to keep the payload small. Friendly
 *     names have to be resolved client-side from the state map.
 *   - `name` and `message` DO appear on external-event rows (an automation
 *     firing, a mobile app entering a zone), and there `name` is the
 *     automation or device name, not the entity's.
 *   - continuous sensors are filtered out server-side, so a temperature that
 *     ticks every ten seconds never reaches this list. That is correct: the
 *     activity view is about things happening, not about readings.
 *
 * A representative 24-hour window on that install returned 1391 rows, which is
 * why every request here is bounded and the result is capped before it reaches
 * React.
 */

import { isRecordObject } from '../components/dashboard/mainboard/mainBoardValueUtils';

/** Default look-back. One day is what "what happened" means to a person. */
export const LOGBOOK_DEFAULT_WINDOW_HOURS = 24;

/** Hard ceiling on the look-back, whatever the caller asks for. */
export const LOGBOOK_MAX_WINDOW_HOURS = 72;

/**
 * Cap on entity ids sent in one request. Home Assistant scans the recorder per
 * entity, and this runs against a Raspberry Pi.
 */
export const LOGBOOK_MAX_ENTITY_IDS = 40;

/** Rows kept after parsing. Beyond this nobody scrolls, and React suffers. */
export const LOGBOOK_MAX_ENTRIES = 250;

/** How long a fetched window stays usable before it is fetched again. */
export const LOGBOOK_CACHE_TTL_MS = 60_000;

export type ActivityActor =
  | { kind: 'user'; userId: string }
  | { kind: 'automation'; name: string; entityId?: string }
  | { kind: 'entity'; entityId: string; state?: string }
  | { kind: 'service'; domain: string; service: string };

export type ActivityEvent = {
  id: string;
  timestampMs: number;
  entityId?: string;
  /** Domain of `entityId`, or the integration domain on an external event. */
  domain?: string;
  /** Raw state the entity moved to, when the row is a state change. */
  state?: string;
  /** Pre-composed sentence Home Assistant supplies on external events. */
  message?: string;
  /** Name Home Assistant supplies on external events only. */
  sourceName?: string;
  icon?: string;
  actor: ActivityActor | null;
};

function toTrimmed(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * `when` arrives as epoch seconds over the websocket and as an ISO string over
 * REST. Both are accepted so a caller that falls back to the REST endpoint gets
 * the same objects out.
 */
export function parseLogbookWhen(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const numeric = Number(value.trim());
  if (Number.isFinite(numeric) && value.trim() !== '') return parseLogbookWhen(numeric);
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Works out who or what caused the row, in descending order of how much the
 * user cares. A person beats the automation they triggered; an automation beats
 * the entity whose state fired it; a bare service call is the last resort.
 */
export function resolveActivityActor(row: Record<string, unknown>): ActivityActor | null {
  const userId = toTrimmed(row.context_user_id);
  if (userId) return { kind: 'user', userId };

  const contextEntityId = toTrimmed(row.context_entity_id);
  const contextName = toTrimmed(row.context_name);
  if (contextName && contextEntityId?.startsWith('automation.')) {
    return { kind: 'automation', name: contextName, entityId: contextEntityId };
  }
  // An automation row describes itself: `domain: 'automation'` with its own
  // friendly name in `name`, and no context pointing anywhere else.
  if (!contextEntityId && toTrimmed(row.domain) === 'automation') {
    const selfName = toTrimmed(row.name);
    if (selfName) return { kind: 'automation', name: selfName, entityId: toTrimmed(row.entity_id) };
  }
  if (contextName) {
    return { kind: 'automation', name: contextName, entityId: contextEntityId };
  }
  if (contextEntityId) {
    return { kind: 'entity', entityId: contextEntityId, state: toTrimmed(row.context_state) };
  }

  const contextDomain = toTrimmed(row.context_domain);
  const contextService = toTrimmed(row.context_service);
  if (contextDomain && contextService) {
    return { kind: 'service', domain: contextDomain, service: contextService };
  }
  return null;
}

/**
 * Parses a raw payload into events, newest first. Anything without a usable
 * timestamp is dropped rather than rendered at the epoch.
 */
export function parseActivityEvents(
  payload: unknown,
  options?: { maxEntries?: number },
): ActivityEvent[] {
  if (!Array.isArray(payload)) return [];
  const maxEntries = options?.maxEntries ?? LOGBOOK_MAX_ENTRIES;

  const events: ActivityEvent[] = [];
  payload.forEach((entry, index) => {
    if (!isRecordObject(entry)) return;
    const timestampMs = parseLogbookWhen(entry.when);
    if (timestampMs === undefined) return;

    const entityId = toTrimmed(entry.entity_id);
    const explicitDomain = toTrimmed(entry.domain);
    events.push({
      id: `${timestampMs}-${index}-${entityId ?? explicitDomain ?? 'event'}`,
      timestampMs,
      entityId,
      domain: explicitDomain ?? entityId?.split('.')[0],
      state: toTrimmed(entry.state),
      message: toTrimmed(entry.message),
      sourceName: toTrimmed(entry.name),
      icon: toTrimmed(entry.icon),
      actor: resolveActivityActor(entry),
    });
  });

  events.sort((first, second) => second.timestampMs - first.timestampMs);
  return events.length > maxEntries ? events.slice(0, maxEntries) : events;
}

/**
 * Home Assistant writes its own lifecycle into the logbook. Spotting the last
 * "started" row gives a second, independent confirmation of the restart instant
 * that utils/haStartup.ts infers from the state map.
 */
export function findHomeAssistantStartEvent(events: readonly ActivityEvent[]): ActivityEvent | null {
  for (const event of events) {
    if (event.domain === 'homeassistant' && event.message === 'started') return event;
  }
  return null;
}

export type LogbookRequestOptions = {
  windowHours?: number;
  entityIds?: readonly string[];
  nowMs?: number;
};

export type LogbookRequest = {
  type: 'logbook/get_events';
  start_time: string;
  end_time: string;
  entity_ids?: string[];
};

/**
 * Builds the request, applying every bound in one place so no caller can widen
 * the window by accident.
 */
export function buildLogbookRequest(options?: LogbookRequestOptions): LogbookRequest {
  const nowMs = options?.nowMs ?? Date.now();
  const requestedHours = options?.windowHours ?? LOGBOOK_DEFAULT_WINDOW_HOURS;
  const windowHours = Math.min(
    LOGBOOK_MAX_WINDOW_HOURS,
    Math.max(1, Number.isFinite(requestedHours) ? requestedHours : LOGBOOK_DEFAULT_WINDOW_HOURS),
  );

  const request: LogbookRequest = {
    type: 'logbook/get_events',
    start_time: new Date(nowMs - windowHours * 3600_000).toISOString(),
    end_time: new Date(nowMs).toISOString(),
  };

  const entityIds = options?.entityIds
    ?.map((entityId) => entityId.trim())
    .filter((entityId) => entityId.length > 0);
  if (entityIds && entityIds.length > 0) {
    request.entity_ids = entityIds.slice(0, LOGBOOK_MAX_ENTITY_IDS);
  }
  return request;
}

export type ActivityFetchStatus = 'ready' | 'empty' | 'unavailable';

export type ActivityFetchResult = {
  status: ActivityFetchStatus;
  events: ActivityEvent[];
  fetchedAtMs: number;
};

export type HaApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

/**
 * Fetches one window.
 *
 * `null` from the transport means the request failed, which is `unavailable`.
 * An empty array means the recorder answered and had nothing, which is `empty`
 * — not an error, and the UI must word it as "no history kept for this".
 */
export async function fetchActivityEvents(
  callApi: HaApiCaller,
  options?: LogbookRequestOptions & { maxEntries?: number },
): Promise<ActivityFetchResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const request = buildLogbookRequest({ ...options, nowMs });
  let payload: unknown = null;
  try {
    payload = await callApi(request as unknown as Record<string, unknown>, { reportError: false });
  } catch {
    return { status: 'unavailable', events: [], fetchedAtMs: nowMs };
  }
  if (payload === null || payload === undefined) {
    return { status: 'unavailable', events: [], fetchedAtMs: nowMs };
  }
  const events = parseActivityEvents(payload, { maxEntries: options?.maxEntries });
  return {
    status: events.length > 0 ? 'ready' : 'empty',
    events,
    fetchedAtMs: nowMs,
  };
}
