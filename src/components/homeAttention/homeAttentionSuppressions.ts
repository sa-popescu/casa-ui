import { useCallback, useEffect, useState } from 'react';
import type { HomeAttentionItem } from './homeAttentionEngine';

export type HomeAttentionSuppressionMode = 'snooze' | 'until_change';
export type HomeAttentionSnoozePreset = 'hour' | 'evening' | 'tomorrow';

export type HomeAttentionSuppression = {
  itemId: string;
  fingerprint: string;
  mode: HomeAttentionSuppressionMode;
  until?: number;
};

export const HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY =
  'ha.dashboard.homeAttention.suppressions.v1';

// What a dismissal is about: this problem on this entity. The time it started
// and its current value stay out, because a Home Assistant restart resets the
// first and a battery keeps changing the second, and either brought an ignored
// item straight back. "Until it changes" therefore means until it is resolved.
export function getHomeAttentionItemFingerprint(item: HomeAttentionItem) {
  return [item.id, item.category].join('|');
}

export function resolveHomeAttentionSnoozeUntil(
  preset: HomeAttentionSnoozePreset,
  now = Date.now(),
) {
  if (preset === 'hour') return now + 60 * 60_000;

  const current = new Date(now);
  if (preset === 'evening') {
    const evening = new Date(current);
    evening.setHours(20, 0, 0, 0);
    if (evening.getTime() <= now) {
      evening.setDate(evening.getDate() + 1);
    }
    return evening.getTime();
  }

  const tomorrow = new Date(current);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow.getTime();
}

function normalizeSuppressions(value: unknown, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, HomeAttentionSuppression>();

  value.forEach((candidate) => {
    if (!candidate || typeof candidate !== 'object') return;
    const input = candidate as Partial<HomeAttentionSuppression>;
    if (
      typeof input.itemId !== 'string' ||
      !input.itemId.trim() ||
      typeof input.fingerprint !== 'string' ||
      !input.fingerprint.trim() ||
      (input.mode !== 'snooze' && input.mode !== 'until_change')
    ) {
      return;
    }
    const until =
      input.mode === 'snooze' && typeof input.until === 'number' && Number.isFinite(input.until)
        ? input.until
        : undefined;
    if (input.mode === 'snooze' && (!until || until <= now)) return;
    unique.set(input.itemId, {
      itemId: input.itemId,
      fingerprint: input.fingerprint,
      mode: input.mode,
      ...(until ? { until } : {}),
    });
  });

  return Array.from(unique.values());
}

export function readHomeAttentionSuppressions(
  storage: Pick<Storage, 'getItem'> | null =
    typeof window === 'undefined' ? null : window.localStorage,
  now = Date.now(),
) {
  if (!storage) return [];
  try {
    const rawValue = storage.getItem(HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY);
    return rawValue ? normalizeSuppressions(JSON.parse(rawValue), now) : [];
  } catch {
    return [];
  }
}

export function saveHomeAttentionSuppressions(
  suppressions: HomeAttentionSuppression[],
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null =
    typeof window === 'undefined' ? null : window.localStorage,
  now = Date.now(),
) {
  const normalized = normalizeSuppressions(suppressions, now);
  const storageKey = HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY;
  if (normalized.length === 0) {
    storage?.removeItem(storageKey);
  } else {
    storage?.setItem(storageKey, JSON.stringify(normalized));
  }
  return normalized;
}

export function isHomeAttentionItemSuppressed(
  item: HomeAttentionItem,
  suppressions: HomeAttentionSuppression[],
  now = Date.now(),
) {
  if (item.severity === 'critical') return false;
  const fingerprint = getHomeAttentionItemFingerprint(item);
  const suppression = suppressions.find(
    (candidate) =>
      candidate.itemId === item.id && candidate.fingerprint === fingerprint,
  );
  if (!suppression) return false;
  return suppression.mode === 'until_change' || Boolean(suppression.until && suppression.until > now);
}

export function useHomeAttentionSuppressions() {
  const [suppressions, setSuppressionsState] = useState(readHomeAttentionSuppressions);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorage = (event: StorageEvent) => {
      if (
        event.storageArea === window.localStorage &&
        event.key === HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY
      ) {
        setSuppressionsState(readHomeAttentionSuppressions());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const updateSuppressions = useCallback(
    (
      updater: (
        current: HomeAttentionSuppression[],
      ) => HomeAttentionSuppression[],
    ) => {
      setSuppressionsState((current) => {
        const next = updater(current);
        return next === current ? current : saveHomeAttentionSuppressions(next);
      });
    },
    [],
  );

  const suppressItem = useCallback(
    (
      item: HomeAttentionItem,
      mode: HomeAttentionSuppressionMode,
      until?: number,
    ) => {
      if (item.severity === 'critical') return;
      updateSuppressions((current) => [
        ...current.filter((entry) => entry.itemId !== item.id),
        {
          itemId: item.id,
          fingerprint: getHomeAttentionItemFingerprint(item),
          mode,
          ...(mode === 'snooze' && until ? { until } : {}),
        },
      ]);
    },
    [updateSuppressions],
  );

  // Several at once, in one write: "Ignore all" in the Activity inbox.
  const suppressItems = useCallback(
    (items: HomeAttentionItem[], mode: HomeAttentionSuppressionMode, until?: number) => {
      const eligible = items.filter((item) => item.severity !== 'critical');
      if (eligible.length === 0) return;
      const ids = new Set(eligible.map((item) => item.id));
      updateSuppressions((current) => [
        ...current.filter((entry) => !ids.has(entry.itemId)),
        ...eligible.map((item) => ({
          itemId: item.id,
          fingerprint: getHomeAttentionItemFingerprint(item),
          mode,
          ...(mode === 'snooze' && until ? { until } : {}),
        })),
      ]);
    },
    [updateSuppressions],
  );

  const pruneSuppressions = useCallback(
    (activeItems: HomeAttentionItem[], now = Date.now()) => {
      const activeFingerprints = new Map(
        activeItems
          .filter((item) => item.severity !== 'critical')
          .map((item) => [item.id, getHomeAttentionItemFingerprint(item)]),
      );
      updateSuppressions((current) => {
        const next = current.filter((entry) => {
          if (entry.mode === 'snooze' && (!entry.until || entry.until <= now)) {
            return false;
          }
          return activeFingerprints.get(entry.itemId) === entry.fingerprint;
        });
        return next.length === current.length ? current : next;
      });
    },
    [updateSuppressions],
  );

  const clearSuppressions = useCallback(() => {
    setSuppressionsState(saveHomeAttentionSuppressions([]));
  }, []);

  return {
    suppressions,
    suppressItem,
    suppressItems,
    pruneSuppressions,
    clearSuppressions,
  };
}
