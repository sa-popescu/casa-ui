import { useCallback, useSyncExternalStore } from 'react';
import type { HomeAttentionItem } from './homeAttentionEngine';

// 'until_change' is what the interface calls Ignore: the alert stays muted
// until someone turns it back on in Settings (or its entity leaves Home
// Assistant). The name is kept so dismissals stored before this change load.
export type HomeAttentionSuppressionMode = 'snooze' | 'until_change';
export type HomeAttentionSnoozePreset = 'hour' | 'evening' | 'tomorrow';

export type HomeAttentionSuppression = {
  itemId: string;
  fingerprint: string;
  mode: HomeAttentionSuppressionMode;
  until?: number;
  // When the choice was made, to merge the lists of two devices.
  at?: number;
  // What the alert said, so Settings can list muted alerts by name.
  title?: string;
};

export const HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY =
  'ha.dashboard.homeAttention.suppressions.v1';

// What a dismissal is about: this problem on this entity. The time it started
// and its current value stay out, because a Home Assistant restart resets the
// first and a battery keeps changing the second, and either brought an ignored
// item straight back.
export function getHomeAttentionItemFingerprint(item: Pick<HomeAttentionItem, 'id' | 'category'>) {
  return [item.id, item.category].join('|');
}

// Item ids are "<category>:<entity or title>", so the fingerprint of a stored
// dismissal can be rebuilt from its id alone. That upgrades dismissals saved
// with the older fingerprint (which also held the start time and value).
function fingerprintFromItemId(itemId: string) {
  const category = itemId.split(':', 1)[0];
  return `${itemId}|${category}`;
}

export function entityIdOfItemId(itemId: string) {
  const rest = itemId.slice(itemId.indexOf(':') + 1);
  return /^[a-z_]+\.[a-z0-9_]+$/.test(rest) ? rest : null;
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

export function normalizeHomeAttentionSuppressions(value: unknown, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, HomeAttentionSuppression>();

  value.forEach((candidate) => {
    if (!candidate || typeof candidate !== 'object') return;
    const input = candidate as Partial<HomeAttentionSuppression>;
    if (
      typeof input.itemId !== 'string' ||
      !input.itemId.trim() ||
      (input.mode !== 'snooze' && input.mode !== 'until_change')
    ) {
      return;
    }
    const until =
      input.mode === 'snooze' && typeof input.until === 'number' && Number.isFinite(input.until)
        ? input.until
        : undefined;
    if (input.mode === 'snooze' && (!until || until <= now)) return;
    const at = typeof input.at === 'number' && Number.isFinite(input.at) ? input.at : undefined;
    const previous = unique.get(input.itemId);
    if (previous && (previous.at ?? 0) > (at ?? 0)) return;
    unique.set(input.itemId, {
      itemId: input.itemId,
      fingerprint: fingerprintFromItemId(input.itemId),
      mode: input.mode,
      ...(until ? { until } : {}),
      ...(at ? { at } : {}),
      ...(typeof input.title === 'string' && input.title.trim() ? { title: input.title.trim() } : {}),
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
    return rawValue ? normalizeHomeAttentionSuppressions(JSON.parse(rawValue), now) : [];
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
  const normalized = normalizeHomeAttentionSuppressions(suppressions, now);
  const storageKey = HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY;
  try {
    if (normalized.length === 0) {
      storage?.removeItem(storageKey);
    } else {
      storage?.setItem(storageKey, JSON.stringify(normalized));
    }
  } catch (error) {
    // A full or blocked storage keeps the choice for this session only.
    console.warn('[CasaUI:attention] could not store dismissals', error);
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

// One list for the whole page: the inbox, the Home chip and Settings read and
// write the same store, and it follows other tabs through the storage event.
let cachedSuppressions: HomeAttentionSuppression[] | null = null;
const listeners = new Set<() => void>();

function currentSuppressions() {
  if (cachedSuppressions === null) cachedSuppressions = readHomeAttentionSuppressions();
  return cachedSuppressions;
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function setHomeAttentionSuppressions(next: HomeAttentionSuppression[]) {
  cachedSuppressions = saveHomeAttentionSuppressions(next);
  notify();
  return cachedSuppressions;
}

export function getHomeAttentionSuppressionsSnapshot() {
  return currentSuppressions();
}

export function subscribeHomeAttentionSuppressions(listener: () => void) {
  listeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === HOME_ATTENTION_SUPPRESSIONS_STORAGE_KEY) {
      cachedSuppressions = readHomeAttentionSuppressions();
      listener();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', handleStorage);
  };
}

function updateSuppressions(updater: (current: HomeAttentionSuppression[]) => HomeAttentionSuppression[]) {
  const current = currentSuppressions();
  const next = updater(current);
  if (next !== current) setHomeAttentionSuppressions(next);
}

function recordFor(item: HomeAttentionItem, mode: HomeAttentionSuppressionMode, until?: number): HomeAttentionSuppression {
  return {
    itemId: item.id,
    fingerprint: getHomeAttentionItemFingerprint(item),
    mode,
    ...(mode === 'snooze' && until ? { until } : {}),
    at: Date.now(),
    title: item.title,
  };
}

export function useHomeAttentionSuppressions() {
  const suppressions = useSyncExternalStore(
    subscribeHomeAttentionSuppressions,
    getHomeAttentionSuppressionsSnapshot,
    getHomeAttentionSuppressionsSnapshot,
  );

  const suppressItem = useCallback(
    (item: HomeAttentionItem, mode: HomeAttentionSuppressionMode, until?: number) => {
      if (item.severity === 'critical') return;
      updateSuppressions((current) => [
        ...current.filter((entry) => entry.itemId !== item.id),
        recordFor(item, mode, until),
      ]);
    },
    [],
  );

  // Several at once, in one write: "Ignore all" in the Activity inbox.
  const suppressItems = useCallback(
    (items: HomeAttentionItem[], mode: HomeAttentionSuppressionMode, until?: number) => {
      const eligible = items.filter((item) => item.severity !== 'critical');
      if (eligible.length === 0) return;
      const ids = new Set(eligible.map((item) => item.id));
      updateSuppressions((current) => [
        ...current.filter((entry) => !ids.has(entry.itemId)),
        ...eligible.map((item) => recordFor(item, mode, until)),
      ]);
    },
    [],
  );

  // Turns an ignored or snoozed alert back on (Settings).
  const releaseItem = useCallback((itemId: string) => {
    updateSuppressions((current) => {
      const next = current.filter((entry) => entry.itemId !== itemId);
      return next.length === current.length ? current : next;
    });
  }, []);

  // Several at once, in one write: Undo after "Ignore all" in the Activity inbox.
  const releaseItems = useCallback((itemIds: string[]) => {
    const ids = new Set(itemIds);
    if (ids.size === 0) return;
    updateSuppressions((current) => {
      const next = current.filter((entry) => !ids.has(entry.itemId));
      return next.length === current.length ? current : next;
    });
  }, []);

  // Drops what no longer means anything: snoozes that ran out or whose alert
  // went away, and mutes whose entity is no longer in Home Assistant. A muted
  // alert that is merely resolved for now stays muted, so a flapping sensor
  // does not come back every time it flaps.
  const pruneSuppressions = useCallback(
    (activeItems: HomeAttentionItem[], knownEntityIds: ReadonlySet<string>, now = Date.now()) => {
      const activeIds = new Set(activeItems.map((item) => item.id));
      updateSuppressions((current) => {
        const next = current.filter((entry) => {
          if (entry.mode === 'snooze') {
            return Boolean(entry.until && entry.until > now) && activeIds.has(entry.itemId);
          }
          const entityId = entityIdOfItemId(entry.itemId);
          return !entityId || knownEntityIds.has(entityId);
        });
        return next.length === current.length ? current : next;
      });
    },
    [],
  );

  const clearSuppressions = useCallback(() => {
    setHomeAttentionSuppressions([]);
  }, []);

  return {
    suppressions,
    suppressItem,
    suppressItems,
    releaseItem,
    releaseItems,
    pruneSuppressions,
    clearSuppressions,
  };
}
