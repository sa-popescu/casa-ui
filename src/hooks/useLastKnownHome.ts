import { createContext, createElement, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { selectHomeStates } from '../compact/home/homeViewModel';
import type { HaConnectionStatus } from '../services/haConnectionState';
import { createHaEntityStore, type HaEntityStore } from '../services/haEntityStore';
import {
  buildLastKnownHome,
  clearLastKnownHome,
  loadLastKnownHome,
  saveLastKnownHome,
} from '../services/lastKnownHome';
import { readWallTabletSettings } from '../services/wallTabletSettings';
import type { Widget } from '../types/dashboardModels';
import type { HaArea } from './useHaLiveConnection';

/**
 * What the page shows while Home Assistant is not answering.
 *
 * - After a reload with no answer yet, a wall tablet shows the home it saved
 *   last (services/lastKnownHome.ts) instead of an empty page.
 * - When the connection drops, the states already on screen stay (the
 *   transports keep them), now marked as old.
 *
 * Either way the page says how old they are and the controls are off until
 * Home Assistant answers again.
 */

export type LastKnownHomeStatus = {
  /** The page shows states Home Assistant has not confirmed: controls off, age shown. */
  isStale: boolean;
  /** When the states on screen were last confirmed; null when not stale. */
  dataAt: number | null;
  /** They come from this device's saved snapshot (the page loaded while Home Assistant was away). */
  isFromCache: boolean;
  /** The rooms saved with that snapshot, while it is shown; null otherwise. */
  cachedAreas: HaArea[] | null;
};

const LIVE_STATUS: LastKnownHomeStatus = { isStale: false, dataAt: null, isFromCache: false, cachedAreas: null };

const LastKnownHomeContext = createContext<LastKnownHomeStatus>(LIVE_STATUS);

export function LastKnownHomeProvider({ value, children }: { value: LastKnownHomeStatus; children: ReactNode }) {
  return createElement(LastKnownHomeContext.Provider, { value }, children);
}

export function useLastKnownHomeStatus(): LastKnownHomeStatus {
  return useContext(LastKnownHomeContext);
}

/**
 * A reconnect that finishes within this time is not worth a marker or greyed
 * controls: the page is hidden and shown again, the bridge resyncs, and it is
 * over before anyone could read it.
 */
export const STALE_GRACE_MS = 3_000;

/**
 * The store the screens read and whether what it holds is old. `liveStore` is
 * the active transport's; the saved snapshot stands in for it only until
 * Home Assistant first answers in this session.
 */
export function useLastKnownHomeSource({
  liveStore,
  haStatus,
}: {
  liveStore: HaEntityStore;
  haStatus: HaConnectionStatus;
}): { store: HaEntityStore; status: LastKnownHomeStatus } {
  // Read once, at start: only a device in wall tablet mode keeps a snapshot.
  const [snapshot] = useState(() => (readWallTabletSettings().enabled ? loadLastKnownHome() : null));
  const [cachedStore] = useState(() => (snapshot ? createHaEntityStore(snapshot.states) : null));
  const liveHasData = useSyncExternalStore(
    liveStore.subscribeRaw,
    () => liveStore.getUpdatedAt() !== null,
    () => liveStore.getUpdatedAt() !== null,
  );
  const isConnected = haStatus === 'connected';

  // Once Home Assistant has answered, this session never goes back to the
  // snapshot: from then on the transport's own states are the last known ones.
  const [hasHeardFromHomeAssistant, setHasHeardFromHomeAssistant] = useState(false);
  if (!hasHeardFromHomeAssistant && (liveHasData || isConnected)) setHasHeardFromHomeAssistant(true);
  const isFromCache = Boolean(cachedStore) && !hasHeardFromHomeAssistant && haStatus !== 'disconnected_by_user';

  // When the connection was lost, which is when the states on screen were last true.
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [isPastGrace, setIsPastGrace] = useState(false);
  useEffect(() => {
    if (isConnected) {
      setLostAt(null);
      setIsPastGrace(false);
      return;
    }
    setLostAt((current) => current ?? Date.now());
    const timer = setTimeout(() => setIsPastGrace(true), STALE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [isConnected]);

  const keepsLiveStates = !isConnected && liveHasData && isPastGrace && haStatus !== 'disconnected_by_user';
  const status: LastKnownHomeStatus = isFromCache
    ? { isStale: true, dataAt: snapshot?.savedAt ?? null, isFromCache: true, cachedAreas: snapshot?.areas ?? null }
    : keepsLiveStates
      ? { isStale: true, dataAt: lostAt, isFromCache: false, cachedAreas: null }
      : LIVE_STATUS;

  // The same object while nothing changed, so the context does not re-render its readers.
  const statusRef = useRef(status);
  const previous = statusRef.current;
  const stable =
    previous.isStale === status.isStale &&
    previous.dataAt === status.dataAt &&
    previous.isFromCache === status.isFromCache &&
    previous.cachedAreas === status.cachedAreas
      ? previous
      : status;
  useEffect(() => {
    statusRef.current = stable;
  }, [stable]);

  return { store: isFromCache && cachedStore ? cachedStore : liveStore, status: stable };
}

// Saved a few seconds after Home Assistant answers, so a new tablet has a
// snapshot soon, then at most once a minute while something changed. The page
// being hidden or closed saves at once, which is what a reload finds.
const FIRST_SAVE_DELAY_MS = 5_000;
const SAVE_INTERVAL_MS = 60_000;
// Saved again after this long even without a change, so the age it shows stays true.
const REFRESH_AFTER_MS = 5 * 60_000;

/**
 * Keeps this device's snapshot of the home while wall tablet mode is on, and
 * forgets it when the mode is turned off.
 */
export function useLastKnownHomeRecorder({
  enabled,
  isConnected,
  store,
  widgets,
  areas,
  extraEntityIds,
}: {
  enabled: boolean;
  isConnected: boolean;
  store: HaEntityStore;
  widgets: Widget[];
  areas: HaArea[];
  /** Entities outside the layout the tablet uses: its wake sensor, the screensaver's buttons. */
  extraEntityIds: readonly string[];
}) {
  const inputsRef = useRef({ widgets, areas, extraEntityIds });
  inputsRef.current = { widgets, areas, extraEntityIds };

  // A device that leaves the mode keeps no copy of the home.
  const wasEnabledRef = useRef(enabled);
  useEffect(() => {
    const wasEnabled = wasEnabledRef.current;
    wasEnabledRef.current = enabled;
    if (wasEnabled && !enabled) clearLastKnownHome();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !isConnected) return;
    let savedVersion = -1;
    let savedAt = 0;
    const save = (force: boolean) => {
      const version = store.getVersion();
      const now = Date.now();
      if (!force && version === savedVersion && now - savedAt < REFRESH_AFTER_MS) return;
      const states = store.getRawSnapshot();
      if (Object.keys(states).length === 0) return;
      const { widgets: currentWidgets, areas: currentAreas, extraEntityIds: extra } = inputsRef.current;
      const entityIds = new Set(Object.keys(selectHomeStates(states, currentWidgets, currentAreas)));
      extra.forEach((entityId) => entityIds.add(entityId));
      saveLastKnownHome(buildLastKnownHome({ states, entityIds, areas: currentAreas, savedAt: now }));
      savedVersion = version;
      savedAt = now;
    };
    const firstSave = setTimeout(() => save(true), FIRST_SAVE_DELAY_MS);
    const interval = setInterval(() => save(false), SAVE_INTERVAL_MS);
    const handleHidden = () => {
      if (document.visibilityState === 'hidden') save(true);
    };
    const handlePageHide = () => save(true);
    document.addEventListener('visibilitychange', handleHidden);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      clearTimeout(firstSave);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleHidden);
      window.removeEventListener('pagehide', handlePageHide);
      // The connection is going away: what is on screen now is the last known home.
      save(true);
    };
  }, [enabled, isConnected, store]);
}
