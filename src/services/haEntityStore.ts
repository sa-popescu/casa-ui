import type { MockEntityState, MockEntityStateMap } from '../types/ha';

/**
 * The one place Home Assistant's states live in the app.
 *
 * Both transports (the panel bridge and the direct websocket) write here, and
 * the interface reads from here through small subscriptions: a component that
 * shows one lamp is told when that lamp changes, not when a power sensor in
 * another room does. React state never holds the whole map, so a change no
 * longer renders the whole board.
 *
 * Two layers:
 * - raw: what Home Assistant reported, which commands confirm against;
 * - view: raw with the overlay laid on it (commands in flight, their outcome,
 *   a vacuum's device readings), which is what the interface shows.
 *
 * An entity that did not change keeps its object, in both layers, even when a
 * full snapshot arrives again (a reconnect, a page shown again): subscribers
 * compare by identity and skip the render.
 */

export type EntityOverlay = (raw: MockEntityStateMap) => MockEntityStateMap;

export type HaEntityStore = {
  getSnapshot: () => MockEntityStateMap;
  getEntity: (entityId: string) => MockEntityState | undefined;
  getRawSnapshot: () => MockEntityStateMap;
  getRawEntity: (entityId: string) => MockEntityState | undefined;
  /** Bumped on every change of the view. */
  getVersion: () => number;
  /** When the transport last delivered states (changed or not); null when cleared. */
  getUpdatedAt: () => number | null;
  /** Any change of the view. */
  subscribe: (listener: () => void) => () => void;
  /** A change of one entity of the view. */
  subscribeEntity: (entityId: string, listener: () => void) => () => void;
  /** Any change of what Home Assistant reported. */
  subscribeRaw: (listener: () => void) => () => void;
  /** A full snapshot: entities missing from it are removed. */
  replace: (states: MockEntityStateMap) => void;
  /** Some entities changed or went away. */
  patch: (updated: MockEntityStateMap, removed?: readonly string[]) => void;
  clear: () => void;
  setOverlay: (overlay: EntityOverlay | null) => void;
};

const EMPTY_MAP: MockEntityStateMap = Object.freeze({}) as MockEntityStateMap;
// Deep enough for Home Assistant attributes (forecasts, group members, colour
// tuples); anything deeper is treated as changed, which only costs a render.
const MAX_COMPARE_DEPTH = 6;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function valuesEqual(left: unknown, right: unknown, depth: number): boolean {
  if (Object.is(left, right)) return true;
  if (depth <= 0) return false;
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!valuesEqual(left[index], right[index], depth - 1)) return false;
    }
    return true;
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    if (leftKeys.length !== Object.keys(right).length) return false;
    for (const key of leftKeys) {
      if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
      if (!valuesEqual(left[key], right[key], depth - 1)) return false;
    }
    return true;
  }
  return false;
}

/** Whether two mapped entities carry the same data. */
export function entitiesEqual(left: MockEntityState | undefined, right: MockEntityState | undefined) {
  if (left === right) return true;
  if (!left || !right) return false;
  return valuesEqual(left, right, MAX_COMPARE_DEPTH);
}

/** Whether two entity maps hold the same entity objects. */
export function sameEntityMap(left: MockEntityStateMap, right: MockEntityStateMap) {
  if (left === right) return true;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((entityId) => left[entityId] === right[entityId]);
}

// The next map, reusing the previous object of every entity whose data is the
// same, and the ids whose object changed (removed ones included). The previous
// map itself comes back when nothing changed.
function reconcile(
  previous: MockEntityStateMap,
  next: MockEntityStateMap,
): { map: MockEntityStateMap; changed: Set<string> } {
  const changed = new Set<string>();
  const map: MockEntityStateMap = {};
  for (const entityId of Object.keys(next)) {
    const before = previous[entityId];
    const after = next[entityId];
    if (before !== undefined && entitiesEqual(before, after)) {
      map[entityId] = before;
    } else {
      map[entityId] = after;
      changed.add(entityId);
    }
  }
  for (const entityId of Object.keys(previous)) {
    if (!(entityId in next)) changed.add(entityId);
  }
  return { map: changed.size === 0 ? previous : map, changed };
}

function changedIds(previous: MockEntityStateMap, next: MockEntityStateMap) {
  const changed = new Set<string>();
  for (const entityId of Object.keys(next)) {
    if (previous[entityId] !== next[entityId]) changed.add(entityId);
  }
  for (const entityId of Object.keys(previous)) {
    if (!(entityId in next)) changed.add(entityId);
  }
  return changed;
}

export function createHaEntityStore(initial: MockEntityStateMap = EMPTY_MAP): HaEntityStore {
  let raw: MockEntityStateMap = initial;
  let view: MockEntityStateMap = initial;
  let overlay: EntityOverlay | null = null;
  let version = 0;
  let updatedAt: number | null = null;
  const listeners = new Set<() => void>();
  const rawListeners = new Set<() => void>();
  const entityListeners = new Map<string, Set<() => void>>();

  const notify = (changedViewIds: Set<string>, rawChanged: boolean) => {
    if (changedViewIds.size > 0) version += 1;
    if (rawChanged) rawListeners.forEach((listener) => listener());
    if (changedViewIds.size === 0) return;
    for (const entityId of changedViewIds) {
      entityListeners.get(entityId)?.forEach((listener) => listener());
    }
    listeners.forEach((listener) => listener());
  };

  // The view for the current raw states: raw itself without an overlay,
  // otherwise the overlay's result with every unchanged entity kept.
  const refreshView = (): Set<string> => {
    if (!overlay) {
      const previous = view;
      view = raw;
      return changedIds(previous, raw);
    }
    const { map, changed } = reconcile(view, overlay(raw));
    view = map;
    return changed;
  };

  const commitRaw = (nextRaw: MockEntityStateMap, rawChangedIds: Set<string>) => {
    if (rawChangedIds.size === 0) return;
    raw = nextRaw;
    if (!overlay) {
      // Without an overlay the view is the raw map, and the raw changes are
      // the view's.
      view = raw;
      notify(rawChangedIds, true);
      return;
    }
    notify(refreshView(), true);
  };

  return {
    getSnapshot: () => view,
    getEntity: (entityId) => view[entityId],
    getRawSnapshot: () => raw,
    getRawEntity: (entityId) => raw[entityId],
    getVersion: () => version,
    getUpdatedAt: () => updatedAt,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeEntity: (entityId, listener) => {
      let set = entityListeners.get(entityId);
      if (!set) {
        set = new Set();
        entityListeners.set(entityId, set);
      }
      set.add(listener);
      return () => {
        const current = entityListeners.get(entityId);
        if (!current) return;
        current.delete(listener);
        if (current.size === 0) entityListeners.delete(entityId);
      };
    },
    subscribeRaw: (listener) => {
      rawListeners.add(listener);
      return () => {
        rawListeners.delete(listener);
      };
    },
    replace: (states) => {
      updatedAt = Date.now();
      const { map, changed } = reconcile(raw, states);
      commitRaw(map, changed);
    },
    patch: (updated, removed = []) => {
      updatedAt = Date.now();
      const changed = new Set<string>();
      let next: MockEntityStateMap | null = null;
      for (const entityId of Object.keys(updated)) {
        const before = raw[entityId];
        const after = updated[entityId];
        if (before !== undefined && entitiesEqual(before, after)) continue;
        next ??= { ...raw };
        next[entityId] = after;
        changed.add(entityId);
      }
      for (const entityId of removed) {
        if (!(entityId in raw)) continue;
        next ??= { ...raw };
        delete next[entityId];
        changed.add(entityId);
      }
      if (next) commitRaw(next, changed);
    },
    clear: () => {
      updatedAt = null;
      commitRaw(EMPTY_MAP, new Set(Object.keys(raw)));
    },
    setOverlay: (nextOverlay) => {
      if (nextOverlay === overlay) return;
      overlay = nextOverlay;
      notify(refreshView(), false);
    },
  };
}
