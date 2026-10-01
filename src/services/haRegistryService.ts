import {
  parseHaDeviceRegistry,
  parseHaEntityRegistry,
  type HaDeviceRegistryEntry,
  type HaEntityRegistryEntry,
} from './haRegistryPresentation';

/**
 * Home Assistant's registries (entities, devices, labels, floors, areas),
 * loaded once per connection and kept current by Home Assistant's own
 * `*_registry_updated` events.
 *
 * Every screen reads the same copy: Home, Rooms, the device details, the Home
 * generator and the favourites all used to fetch and poll on their own. A
 * registry is loaded the first time something asks for it (`require`), and
 * then reloaded only when Home Assistant says it changed. A transport that
 * cannot deliver events (a panel script older than bridge protocol 7) falls
 * back to a slow poll and a reload when the page comes back into view.
 *
 * Areas normally arrive live through the transport; the `area` registry is
 * here for screens that list them without one.
 */

export type HaRegistryKind = 'entity' | 'device' | 'label' | 'floor' | 'area';

export const HA_REGISTRY_KINDS: readonly HaRegistryKind[] = ['entity', 'device', 'label', 'floor', 'area'];

// Home Assistant's event for each registry. The panel bridge forwards exactly
// these and nothing else (see docs/home-assistant-panel-bridge.md).
export const HA_REGISTRY_EVENT_TYPES: Readonly<Record<HaRegistryKind, string>> = {
  entity: 'entity_registry_updated',
  device: 'device_registry_updated',
  label: 'label_registry_updated',
  floor: 'floor_registry_updated',
  area: 'area_registry_updated',
};

export function registryKindForEvent(eventType: unknown): HaRegistryKind | null {
  if (typeof eventType !== 'string') return null;
  return HA_REGISTRY_KINDS.find((kind) => HA_REGISTRY_EVENT_TYPES[kind] === eventType) ?? null;
}

// The full list first; the display list when this user may not read it.
const REGISTRY_REQUESTS: Readonly<Record<HaRegistryKind, readonly string[]>> = {
  entity: ['config/entity_registry/list', 'config/entity_registry/list_for_display'],
  device: ['config/device_registry/list', 'config/device_registry/list_for_display'],
  label: ['config/label_registry/list', 'config/label_registry/list_for_display'],
  floor: ['config/floor_registry/list'],
  area: ['config/area_registry/list'],
};

// The row key of each registry, for a local update after a write.
const ROW_ID_FIELDS: Readonly<Record<HaRegistryKind, readonly string[]>> = {
  entity: ['entity_id'],
  device: ['id', 'device_id'],
  label: ['label_id'],
  floor: ['floor_id'],
  area: ['area_id'],
};

// The background refresh for transports without registry events.
export const REGISTRY_POLL_MS = 5 * 60_000;
// Home Assistant sends one event per changed row; a rename of a device with
// twenty entities is one reload, not twenty.
const EVENT_DEBOUNCE_MS = 400;

export type HaRegistryState = {
  /** Asked for and answered (possibly with nothing, for a user who may not read it). */
  loaded: boolean;
  /** The list as Home Assistant answered it; null until loaded or when unavailable. */
  payload: unknown;
};

export type HaRegistrySnapshot = {
  connected: boolean;
  registries: Readonly<Record<HaRegistryKind, HaRegistryState>>;
  entities: HaEntityRegistryEntry[];
  devices: HaDeviceRegistryEntry[];
};

export type HaRegistryApi = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<TResponse | null>;

/** Delivers the kind of every registry Home Assistant reports as changed. */
export type HaRegistryEventSource = (listener: (kind: HaRegistryKind) => void) => () => void;

export type HaRegistryService = {
  getSnapshot: () => HaRegistrySnapshot;
  subscribe: (listener: () => void) => () => void;
  connect: (options: { callApi: HaRegistryApi; events?: HaRegistryEventSource | null }) => void;
  disconnect: () => void;
  /** Loads these registries (once) and keeps them current; the result releases them. */
  require: (kinds: readonly HaRegistryKind[]) => () => void;
  refresh: (kinds?: readonly HaRegistryKind[]) => Promise<void>;
  /**
   * A row the app itself changed and Home Assistant accepted, applied at once
   * instead of waiting for the reload the event brings.
   */
  patchRow: (kind: HaRegistryKind, rowId: string, patch: Record<string, unknown>) => void;
};

const EMPTY_STATE: HaRegistryState = Object.freeze({ loaded: false, payload: null });

function emptyRegistries(): Record<HaRegistryKind, HaRegistryState> {
  return { entity: EMPTY_STATE, device: EMPTY_STATE, label: EMPTY_STATE, floor: EMPTY_STATE, area: EMPTY_STATE };
}

function buildSnapshot(connected: boolean, registries: Record<HaRegistryKind, HaRegistryState>, previous?: HaRegistrySnapshot): HaRegistrySnapshot {
  return {
    connected,
    registries,
    entities:
      previous && previous.registries.entity.payload === registries.entity.payload
        ? previous.entities
        : parseHaEntityRegistry(registries.entity.payload),
    devices:
      previous && previous.registries.device.payload === registries.device.payload
        ? previous.devices
        : parseHaDeviceRegistry(registries.device.payload),
  };
}

function matchesRow(row: unknown, kind: HaRegistryKind, rowId: string) {
  if (!row || typeof row !== 'object') return false;
  const record = row as Record<string, unknown>;
  return ROW_ID_FIELDS[kind].some((field) => record[field] === rowId);
}

export function createHaRegistryService({
  pollIntervalMs = REGISTRY_POLL_MS,
  eventDebounceMs = EVENT_DEBOUNCE_MS,
}: { pollIntervalMs?: number; eventDebounceMs?: number } = {}): HaRegistryService {
  let snapshot = buildSnapshot(false, emptyRegistries());
  let callApi: HaRegistryApi | null = null;
  // Bumped on every connect and disconnect: an answer from an older
  // connection is dropped.
  let generation = 0;
  const requestSequence: Record<HaRegistryKind, number> = { entity: 0, device: 0, label: 0, floor: 0, area: 0 };
  const demand: Record<HaRegistryKind, number> = { entity: 0, device: 0, label: 0, floor: 0, area: 0 };
  const listeners = new Set<() => void>();
  const pendingEvents = new Set<HaRegistryKind>();
  let eventTimer: ReturnType<typeof setTimeout> | null = null;
  let stopEvents: (() => void) | null = null;
  let stopPolling: (() => void) | null = null;

  const publish = (registries: Record<HaRegistryKind, HaRegistryState>, connected = snapshot.connected) => {
    snapshot = buildSnapshot(connected, registries, snapshot);
    listeners.forEach((listener) => listener());
  };

  // What is kept current: what someone asked for, and what is already loaded
  // (a screen that let go of a registry may come back to it).
  const active = () =>
    HA_REGISTRY_KINDS.filter((kind) => demand[kind] > 0 || snapshot.registries[kind].loaded);

  const load = async (kind: HaRegistryKind) => {
    const api = callApi;
    if (!api) return;
    const currentGeneration = generation;
    requestSequence[kind] += 1;
    const sequence = requestSequence[kind];
    let payload: unknown = null;
    for (const type of REGISTRY_REQUESTS[kind]) {
      try {
        payload = await api<unknown>({ type }, { reportError: false });
      } catch {
        payload = null;
      }
      if (payload !== null && payload !== undefined) break;
    }
    // A newer connection, or a newer request for the same registry, wins.
    if (currentGeneration !== generation || sequence !== requestSequence[kind]) return;
    publish({ ...snapshot.registries, [kind]: { loaded: true, payload: payload ?? null } });
  };

  const refresh = async (kinds: readonly HaRegistryKind[] = active()) => {
    if (!callApi) return;
    await Promise.all(kinds.map((kind) => load(kind)));
  };

  const flushEvents = () => {
    eventTimer = null;
    const kept = new Set(active());
    const kinds = [...pendingEvents].filter((kind) => kept.has(kind));
    pendingEvents.clear();
    if (kinds.length > 0) void refresh(kinds);
  };

  const onEvent = (kind: HaRegistryKind) => {
    pendingEvents.add(kind);
    if (eventTimer !== null) return;
    eventTimer = setTimeout(flushEvents, eventDebounceMs);
  };

  // Without events: a slow poll, and a reload when the page comes back.
  const startPolling = () => {
    if (typeof window === 'undefined') return () => undefined;
    const interval = window.setInterval(() => void refresh(), pollIntervalMs);
    const onFocus = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  };

  const stopWatching = () => {
    stopEvents?.();
    stopEvents = null;
    stopPolling?.();
    stopPolling = null;
    if (eventTimer !== null) clearTimeout(eventTimer);
    eventTimer = null;
    pendingEvents.clear();
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    connect: ({ callApi: api, events }) => {
      stopWatching();
      generation += 1;
      callApi = api;
      if (events) {
        stopEvents = events(onEvent);
      } else {
        stopPolling = startPolling();
      }
      publish(snapshot.registries, true);
      void refresh();
    },
    disconnect: () => {
      stopWatching();
      generation += 1;
      callApi = null;
      publish(emptyRegistries(), false);
    },
    require: (kinds) => {
      const added = kinds.filter((kind) => {
        demand[kind] += 1;
        return demand[kind] === 1 && !snapshot.registries[kind].loaded;
      });
      if (added.length > 0 && callApi) void refresh(added);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        kinds.forEach((kind) => {
          demand[kind] = Math.max(0, demand[kind] - 1);
        });
      };
    },
    refresh,
    patchRow: (kind, rowId, patch) => {
      const current = snapshot.registries[kind];
      if (!Array.isArray(current.payload)) return;
      let changed = false;
      const payload = current.payload.map((row) => {
        if (!matchesRow(row, kind, rowId)) return row;
        changed = true;
        return { ...(row as Record<string, unknown>), ...patch };
      });
      if (!changed) return;
      publish({ ...snapshot.registries, [kind]: { loaded: true, payload } });
    },
  };
}
