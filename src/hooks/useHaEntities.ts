import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useHaEntityStore } from '../context/HaDataContext';
import { sameEntityMap, type HaEntityStore } from '../services/haEntityStore';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';

/**
 * Reading Home Assistant's states from the store (services/haEntityStore.ts).
 *
 * Each hook subscribes to as little as it can: one entity, a list of them, or
 * a selection over the whole map that re-renders only when the selection
 * itself changed. The store comes from HaDataProvider; `store` overrides it
 * for code that holds its own transport (onboarding, the baby monitor).
 */

type Equality<T> = (left: T, right: T) => boolean;

const identity: Equality<unknown> = Object.is;

/** One entity, as the interface shows it. Re-renders only when it changes. */
export function useEntity(entityId: string | null | undefined, store?: HaEntityStore): MockEntityState | undefined {
  const contextStore = useHaEntityStore();
  const source = store ?? contextStore;
  const id = entityId?.trim() ?? '';
  const subscribe = useCallback(
    (listener: () => void) => (id ? source.subscribeEntity(id, listener) : () => undefined),
    [id, source],
  );
  const getSnapshot = useCallback(() => (id ? source.getEntity(id) : undefined), [id, source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Several entities, as a map with only those present. The map keeps its
 * identity while none of them changed.
 */
export function useEntities(entityIds: readonly string[], store?: HaEntityStore): MockEntityStateMap {
  const contextStore = useHaEntityStore();
  const source = store ?? contextStore;
  const key = entityIds.join('\u0000');
  // The ids as a stable list, for the callbacks below.
  const ids = useMemo(() => (key ? key.split('\u0000') : []), [key]);
  const subscribe = useCallback(
    (listener: () => void) => {
      const unsubscribes = ids.map((entityId) => source.subscribeEntity(entityId, listener));
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    [ids, source],
  );
  const getSnapshot = useMemo(() => {
    let last: MockEntityStateMap | null = null;
    return () => {
      const next: MockEntityStateMap = {};
      for (const entityId of ids) {
        const entity = source.getEntity(entityId);
        if (entity) next[entityId] = entity;
      }
      if (last && sameEntityMap(last, next)) return last;
      last = next;
      return next;
    };
  }, [ids, source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * A value selected from the whole map. The selector runs on every change of
 * the store, but the component renders again only when `isEqual` says the
 * selection differs from the last one. Pass a stable selector (useCallback)
 * and a cheap equality.
 */
export function useEntityStates<T>(
  selector: (states: MockEntityStateMap) => T,
  isEqual: Equality<T> = identity as Equality<T>,
  options?: { raw?: boolean; store?: HaEntityStore },
): T {
  const contextStore = useHaEntityStore();
  const source = options?.store ?? contextStore;
  const raw = options?.raw === true;
  // The value last rendered, written after commit, so a re-created selector
  // that selects the same thing hands back the same object. The pattern is
  // React's own useSyncExternalStoreWithSelector.
  const committedRef = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
  const getSelection = useMemo(() => {
    let hasMemo = false;
    let memoSnapshot: MockEntityStateMap;
    let memoValue: T;
    return () => {
      const snapshot = raw ? source.getRawSnapshot() : source.getSnapshot();
      if (hasMemo && snapshot === memoSnapshot) return memoValue;
      const selected = selector(snapshot);
      const previous = hasMemo
        ? { has: true, value: memoValue }
        : committedRef.current;
      const value = previous.has && isEqual(previous.value, selected) ? previous.value : selected;
      hasMemo = true;
      memoSnapshot = snapshot;
      memoValue = value;
      return value;
    };
  }, [isEqual, raw, selector, source]);
  const subscribe = raw ? source.subscribeRaw : source.subscribe;
  const value = useSyncExternalStore(subscribe, getSelection, getSelection);
  useEffect(() => {
    committedRef.current = { has: true, value };
  }, [value]);
  return value;
}

/**
 * The whole map. Only for a page or a sheet that reads many entities at once;
 * it renders again on every change, but nothing above it does.
 */
export function useHaStates(options?: { raw?: boolean; store?: HaEntityStore }): MockEntityStateMap {
  const contextStore = useHaEntityStore();
  const source = options?.store ?? contextStore;
  const raw = options?.raw === true;
  const subscribe = raw ? source.subscribeRaw : source.subscribe;
  const getSnapshot = raw ? source.getRawSnapshot : source.getSnapshot;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Equality for selections that are entity maps. */
export const entityMapEquality: Equality<MockEntityStateMap> = sameEntityMap;

/** Equality for lists of strings (entity ids and the like). */
export function sameStringList(left: readonly string[], right: readonly string[]) {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((entry, index) => entry === right[index]);
}
