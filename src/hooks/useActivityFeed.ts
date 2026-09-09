/**
 * Loads and shapes the "what changed" feed.
 *
 * Two things happen here that the raw payload cannot do on its own:
 *
 *   1. Names. The websocket logbook omits friendly names on state-change rows
 *      (see services/haLogbook.ts), so every entity id is resolved against the
 *      state map and the entity registry before it reaches the screen.
 *   2. Rooms. The logbook knows nothing about areas, so the room filter is
 *      built here from the entity and device registries.
 *
 * Requests are bounded: one window per open, refreshed no more often than
 * LOGBOOK_CACHE_TTL_MS, and never at all while the sheet is closed.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HaArea } from './useHaLiveConnection';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../services/haRegistryPresentation';
import {
  fetchActivityEvents,
  LOGBOOK_CACHE_TTL_MS,
  LOGBOOK_DEFAULT_WINDOW_HOURS,
  type ActivityEvent,
  type ActivityFetchStatus,
  type HaApiCaller,
} from '../services/haLogbook';

export type ActivityEntityMeta = {
  entityId: string;
  name: string;
  domain: string;
  areaId?: string;
  areaName?: string;
};

export type ActivityEntityIndex = Record<string, ActivityEntityMeta>;

export type BuildActivityIndexInput = {
  haStates?: Record<string, { rawAttributes?: Record<string, unknown> } | undefined>;
  haAreas?: readonly HaArea[];
  haEntityRegistry?: readonly HaEntityRegistryEntry[];
  haDeviceRegistry?: readonly HaDeviceRegistryEntry[];
};

function toTrimmed(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Builds the lookup the feed needs. An entity's area comes from its own
 * registry entry when it has one and from its device otherwise, which is the
 * same precedence Home Assistant itself uses.
 */
export function buildActivityEntityIndex({
  haStates,
  haAreas,
  haEntityRegistry,
  haDeviceRegistry,
}: BuildActivityIndexInput): ActivityEntityIndex {
  const areaNameById = new Map((haAreas ?? []).map((area) => [area.area_id, area.name]));
  const areaIdByDeviceId = new Map(
    (haDeviceRegistry ?? [])
      .filter((device) => Boolean(device.areaId))
      .map((device) => [device.id, device.areaId as string]),
  );

  const index: ActivityEntityIndex = {};

  const assign = (entityId: string, name: string | undefined, areaId: string | undefined) => {
    const domain = entityId.split('.')[0] ?? '';
    const existing = index[entityId];
    const resolvedAreaId = areaId ?? existing?.areaId;
    index[entityId] = {
      entityId,
      name: name ?? existing?.name ?? entityId,
      domain,
      areaId: resolvedAreaId,
      areaName: resolvedAreaId ? areaNameById.get(resolvedAreaId) : undefined,
    };
  };

  (haEntityRegistry ?? []).forEach((entry) => {
    const areaId = entry.areaId ?? (entry.deviceId ? areaIdByDeviceId.get(entry.deviceId) : undefined);
    assign(entry.entityId, entry.name ?? entry.originalName, areaId);
  });

  // The state map wins on the display name: `friendly_name` is what every other
  // surface in this app shows, and a card and the feed must agree.
  Object.entries(haStates ?? {}).forEach(([entityId, entity]) => {
    assign(entityId, toTrimmed(entity?.rawAttributes?.friendly_name), undefined);
  });

  return index;
}

export type ActivityFilters = {
  /** Area id, or 'all'. */
  areaId: string;
  /** Entity domain, or 'all'. */
  domain: string;
};

export const ACTIVITY_FILTER_ALL = 'all';

export type ActivityFeedView = {
  status: 'idle' | 'loading' | ActivityFetchStatus;
  events: ActivityEvent[];
  /** Events after the room and domain filters, newest first. */
  visibleEvents: ActivityEvent[];
  filters: ActivityFilters;
  setFilters: (next: Partial<ActivityFilters>) => void;
  /** Areas that actually appear in the fetched window; nothing else is offered. */
  availableAreas: { id: string; name: string }[];
  /** Domains that actually appear in the fetched window. */
  availableDomains: string[];
  entityIndex: ActivityEntityIndex;
  refresh: () => void;
  fetchedAtMs: number | null;
};

export type UseActivityFeedInput = BuildActivityIndexInput & {
  /** Nothing is requested while this is false. Wire it to the sheet's open state. */
  isOpen: boolean;
  isConnected: boolean;
  onCallApi?: HaApiCaller;
  windowHours?: number;
};

export function useActivityFeed({
  isOpen,
  isConnected,
  onCallApi,
  windowHours = LOGBOOK_DEFAULT_WINDOW_HOURS,
  haStates,
  haAreas,
  haEntityRegistry,
  haDeviceRegistry,
}: UseActivityFeedInput): ActivityFeedView {
  const [status, setStatus] = useState<ActivityFeedView['status']>('idle');
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [fetchedAtMs, setFetchedAtMs] = useState<number | null>(null);
  const [filters, setFiltersState] = useState<ActivityFilters>({
    areaId: ACTIVITY_FILTER_ALL,
    domain: ACTIVITY_FILTER_ALL,
  });
  const [refreshToken, setRefreshToken] = useState(0);
  const lastFetchRef = useRef(0);
  const requestSeqRef = useRef(0);

  const entityIndex = useMemo(
    () => buildActivityEntityIndex({ haStates, haAreas, haEntityRegistry, haDeviceRegistry }),
    [haAreas, haDeviceRegistry, haEntityRegistry, haStates],
  );

  useEffect(() => {
    if (!isOpen || !isConnected || !onCallApi) return;

    const nowMs = Date.now();
    // Reopening the sheet inside the TTL reuses what is already on screen.
    if (refreshToken === 0 && nowMs - lastFetchRef.current < LOGBOOK_CACHE_TTL_MS && events.length > 0) {
      return;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    setStatus((current) => (current === 'ready' ? current : 'loading'));

    void fetchActivityEvents(onCallApi, { windowHours, nowMs }).then((result) => {
      if (cancelled || seq !== requestSeqRef.current) return;
      lastFetchRef.current = result.fetchedAtMs;
      setEvents(result.events);
      setStatus(result.status);
      setFetchedAtMs(result.fetchedAtMs);
    });

    return () => {
      cancelled = true;
    };
    // `events.length` is read for the freshness guard but must not retrigger
    // the effect, or a successful fetch would immediately schedule another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, isOpen, onCallApi, refreshToken, windowHours]);

  const { availableAreas, availableDomains } = useMemo(() => {
    const areas = new Map<string, string>();
    const domains = new Set<string>();
    events.forEach((event) => {
      if (event.domain) domains.add(event.domain);
      const meta = event.entityId ? entityIndex[event.entityId] : undefined;
      if (meta?.areaId && meta.areaName) areas.set(meta.areaId, meta.areaName);
    });
    return {
      availableAreas: [...areas.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((first, second) => first.name.localeCompare(second.name)),
      availableDomains: [...domains].sort(),
    };
  }, [entityIndex, events]);

  const visibleEvents = useMemo(() => {
    if (filters.areaId === ACTIVITY_FILTER_ALL && filters.domain === ACTIVITY_FILTER_ALL) {
      return events;
    }
    return events.filter((event) => {
      if (filters.domain !== ACTIVITY_FILTER_ALL && event.domain !== filters.domain) return false;
      if (filters.areaId !== ACTIVITY_FILTER_ALL) {
        const meta = event.entityId ? entityIndex[event.entityId] : undefined;
        if (meta?.areaId !== filters.areaId) return false;
      }
      return true;
    });
  }, [entityIndex, events, filters.areaId, filters.domain]);

  const setFilters = useCallback((next: Partial<ActivityFilters>) => {
    setFiltersState((current) => ({ ...current, ...next }));
  }, []);

  const refresh = useCallback(() => setRefreshToken((token) => token + 1), []);

  return {
    status,
    events,
    visibleEvents,
    filters,
    setFilters,
    availableAreas,
    availableDomains,
    entityIndex,
    refresh,
    fetchedAtMs,
  };
}

export default useActivityFeed;
