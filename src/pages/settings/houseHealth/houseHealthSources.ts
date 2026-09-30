import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fetchActivityEvents, type ActivityEvent } from '../../../services/haLogbook';
import { classifySharedDocumentFailure } from '../../../services/haSharedDocuments';
import {
  buildConfigEntriesRequest,
  buildZhaDevicesRequest,
  parseConfigEntries,
  parseZhaDevices,
  type HaConfigEntry,
  type ZhaDevice,
} from './houseHealthPayloads';

/*
 * Loading what the House health page needs beyond the states and registries.
 *
 * The integration list is read by the shell (for the count in the Activity
 * inbox) and by the page; one module-level copy keeps them from asking twice
 * and from disagreeing. The Zigbee list and the recovery history are read by
 * the page only, while it is open.
 */

export type HealthApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

/**
 * idle: not asked yet; offline: no connection; unsupported: this Home
 * Assistant (or its Casa UI panel script) does not know the command;
 * unauthorized: Home Assistant answers administrators only.
 */
export type HealthSourceStatus = 'idle' | 'loading' | 'ready' | 'offline' | 'unsupported' | 'unauthorized' | 'error';

/* ------------------------------------------------------------------ */
/* Integration entries, shared                                         */
/* ------------------------------------------------------------------ */

export type ConfigEntriesSnapshot = {
  status: HealthSourceStatus;
  /** The last list read; kept through a failed refresh. */
  entries: HaConfigEntry[] | null;
  fetchedAt: number | null;
};

const INITIAL_SNAPSHOT: ConfigEntriesSnapshot = { status: 'idle', entries: null, fetchedAt: null };
let configEntriesSnapshot: ConfigEntriesSnapshot = INITIAL_SNAPSHOT;
let configEntriesInFlight: Promise<void> | null = null;
const configEntriesListeners = new Set<() => void>();

function publishConfigEntries(next: ConfigEntriesSnapshot) {
  configEntriesSnapshot = next;
  configEntriesListeners.forEach((listener) => listener());
}

export function getConfigEntriesSnapshot() {
  return configEntriesSnapshot;
}

export function subscribeConfigEntries(listener: () => void) {
  configEntriesListeners.add(listener);
  return () => {
    configEntriesListeners.delete(listener);
  };
}

/** Tests only: forget the list between cases. */
export function resetConfigEntriesStore() {
  configEntriesSnapshot = INITIAL_SNAPSHOT;
  configEntriesInFlight = null;
}

/**
 * Reads config_entries/get unless a list younger than `maxAgeMs` is already
 * here. Concurrent callers share one request.
 */
export function refreshConfigEntries(
  callApi: HealthApiCaller | null | undefined,
  { connected, maxAgeMs = 0 }: { connected: boolean; maxAgeMs?: number },
): Promise<void> {
  if (!connected || !callApi) {
    if (configEntriesSnapshot.status !== 'offline') {
      publishConfigEntries({ ...configEntriesSnapshot, status: 'offline' });
    }
    return Promise.resolve();
  }
  const { status, fetchedAt } = configEntriesSnapshot;
  if (maxAgeMs > 0 && status === 'ready' && fetchedAt !== null && Date.now() - fetchedAt < maxAgeMs) {
    return Promise.resolve();
  }
  if (configEntriesInFlight) return configEntriesInFlight;
  if (!configEntriesSnapshot.entries) publishConfigEntries({ ...configEntriesSnapshot, status: 'loading' });
  const run = (async () => {
    try {
      const answer = await callApi(buildConfigEntriesRequest(), { reportError: false, throwOnError: true });
      const entries = parseConfigEntries(answer);
      publishConfigEntries(
        entries
          ? { status: 'ready', entries, fetchedAt: Date.now() }
          : { ...configEntriesSnapshot, status: 'error' },
      );
    } catch (error) {
      const failure = classifySharedDocumentFailure(error, true);
      if (failure === 'error') console.warn('[CasaUI:health] integration list unavailable', error);
      // A command this installation refuses stays refused: drop the old list.
      publishConfigEntries({
        status: failure,
        entries: failure === 'error' ? configEntriesSnapshot.entries : null,
        fetchedAt: configEntriesSnapshot.fetchedAt,
      });
    } finally {
      configEntriesInFlight = null;
    }
  })();
  configEntriesInFlight = run;
  return run;
}

export function useConfigEntriesSnapshot() {
  return useSyncExternalStore(subscribeConfigEntries, getConfigEntriesSnapshot, getConfigEntriesSnapshot);
}

/** How often the shell reads the integration list again while Casa UI is open. */
export const CONFIG_ENTRIES_REFRESH_MS = 5 * 60_000;

/**
 * Keeps the shared integration list current: on connect, every few minutes,
 * and when the page comes back into view.
 */
export function useConfigEntriesRefresh(connected: boolean, callApi: HealthApiCaller | null | undefined) {
  useEffect(() => {
    if (!connected || !callApi) {
      void refreshConfigEntries(callApi, { connected: false });
      return undefined;
    }
    void refreshConfigEntries(callApi, { connected, maxAgeMs: 30_000 });
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshConfigEntries(callApi, { connected, maxAgeMs: 60_000 });
      }
    };
    const interval = window.setInterval(refresh, CONFIG_ENTRIES_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [callApi, connected]);
}

/* ------------------------------------------------------------------ */
/* The Zigbee network, for the page                                    */
/* ------------------------------------------------------------------ */

export type ZhaDevicesState = { status: HealthSourceStatus; devices: ZhaDevice[] | null };

/**
 * zha/devices while the page is open. Home Assistant answers administrators
 * only and logs every refusal, so a viewer known not to be one is not asked;
 * neither is a house without ZHA (`enabled` false).
 */
export function useZhaDevices({
  connected,
  callApi,
  allowed,
  enabled = true,
}: {
  connected: boolean;
  callApi?: HealthApiCaller | null;
  allowed: boolean;
  enabled?: boolean;
}) {
  const [state, setState] = useState<ZhaDevicesState>({ status: 'idle', devices: null });
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!enabled) {
      setState({ status: 'idle', devices: null });
      return;
    }
    if (!allowed) {
      setState({ status: 'unauthorized', devices: null });
      return;
    }
    if (!connected || !callApi) {
      setState((current) => ({ status: 'offline', devices: current.devices }));
      return;
    }
    setState((current) => ({ status: current.devices ? current.status : 'loading', devices: current.devices }));
    try {
      const answer = await callApi(buildZhaDevicesRequest(), { reportError: false, throwOnError: true });
      if (requestRef.current !== requestId) return;
      const devices = parseZhaDevices(answer);
      setState(devices ? { status: 'ready', devices } : { status: 'error', devices: null });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      const failure = classifySharedDocumentFailure(error, true);
      if (failure === 'error') console.warn('[CasaUI:health] Zigbee network unavailable', error);
      setState({ status: failure, devices: null });
    }
  }, [allowed, callApi, connected, enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { ...state, refresh };
}

/* ------------------------------------------------------------------ */
/* The recovery helpers' history, for the page                         */
/* ------------------------------------------------------------------ */

/** The logbook keeps more, but the page reads the longest window it allows. */
export const RECOVERY_HISTORY_HOURS = 72;

export type RecoveryHistoryState = {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'unavailable';
  events: ActivityEvent[];
};

export function useRecoveryHistory({
  connected,
  callApi,
  entityIds,
}: {
  connected: boolean;
  callApi?: HealthApiCaller | null;
  entityIds: readonly string[];
}): RecoveryHistoryState {
  const [state, setState] = useState<RecoveryHistoryState>({ status: 'idle', events: [] });
  const key = entityIds.join(',');

  useEffect(() => {
    if (!key) {
      setState({ status: 'idle', events: [] });
      return undefined;
    }
    if (!connected || !callApi) {
      setState({ status: 'unavailable', events: [] });
      return undefined;
    }
    let cancelled = false;
    setState((current) => ({ status: current.events.length ? current.status : 'loading', events: current.events }));
    void fetchActivityEvents(callApi, { windowHours: RECOVERY_HISTORY_HOURS, entityIds: key.split(','), maxEntries: 60 })
      .then((result) => {
        // Newest first, as parseActivityEvents returns them.
        if (!cancelled) setState({ status: result.status, events: result.events });
      });
    return () => {
      cancelled = true;
    };
  }, [callApi, connected, key]);

  return state;
}
