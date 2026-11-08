import { STATIC_URL_PATH } from '../../navigation/servedPaths';

/**
 * In-page recovery for a Casa UI device (a wall tablet, a laptop that opted
 * in). The device's poll loop stops while the page has no Home Assistant
 * connection, and sometimes the page never gets one back by itself: the Home
 * Assistant page around the panel kept a dead websocket after a restart, or
 * the browser froze the page for hours and woke it half working. Then only a
 * full reload helps, which used to mean walking to the tablet.
 *
 * So the agent remembers when it last heard from Home Assistant. After
 * RECOVERY_STALE_MS without an answer it asks the server for a small static
 * file. Only when that answers (Home Assistant is up and reachable, so a new
 * page would connect) does it reload the whole page, the Home Assistant page
 * around the panel included. While the internet or Home Assistant is down it
 * waits: a reload then would only show the browser's error page.
 *
 * Reloads are limited (RECOVERY_MAX_RELOADS in RECOVERY_WINDOW_MS) so a fault
 * a reload does not cure cannot turn into a reload loop, and none happens
 * while someone is using the screen.
 */

// No answer from Home Assistant for this long counts as a lost connection.
export const RECOVERY_STALE_MS = 2 * 60_000;
// After the page wakes up (shown again, unfrozen, back online) the connection
// gets this long to come back by itself before anything is done.
export const RECOVERY_RESUME_GRACE_MS = 25_000;
// A touch, a click or a key this recently means someone is using the screen.
export const RECOVERY_USER_IDLE_MS = 60_000;
// How often the agent looks at the connection.
export const RECOVERY_CHECK_MS = 15_000;
// How long the server gets to answer the probe.
export const RECOVERY_PROBE_TIMEOUT_MS = 8_000;
export const RECOVERY_MAX_RELOADS = 3;
export const RECOVERY_WINDOW_MS = 30 * 60_000;
// A reload this recent is told to Home Assistant once the page is back
// (casaui/device/note), so the connection log says how the screen returned.
export const RECOVERY_NOTE_WINDOW_MS = 5 * 60_000;

const STORAGE_KEY = 'casaui.device.recovery.v1';
// The file asked for: served by the integration without signing in (an
// unauthenticated /api call would count as a failed login and could get the
// tablet's address banned), and sent with no-cache, so an answer comes from
// Home Assistant itself rather than from a cache on the way.
export const RECOVERY_PROBE_PATH = `${STATIC_URL_PATH}/index.html`;

export type RecoveryReason = 'stale';

export type RecoveryRecord = {
  // When this browser reloaded itself, newest last, within the window.
  reloads: number[];
  // The last reload, for the connection log of the next page; `noted` once
  // Home Assistant was told about it.
  last: { at: number; reason: RecoveryReason; offlineMs: number; noted: boolean } | null;
};

export type RecoveryInput = {
  now: number;
  enabled: boolean;
  // When Home Assistant last answered this device.
  lastContactAt: number;
  // When the page last woke up: loaded, shown again, unfrozen or back online.
  resumedAt: number;
  // When someone last touched, clicked or typed here.
  lastInputAt: number;
  reloads: readonly number[];
};

export type RecoveryDecision = 'ok' | 'wait' | 'busy' | 'limited' | 'probe';

/** What the agent should do now: nothing, or ask whether Home Assistant answers. */
export function decideRecovery(input: RecoveryInput): RecoveryDecision {
  const { now, enabled, lastContactAt, resumedAt, lastInputAt, reloads } = input;
  if (!enabled) return 'ok';
  if (now - lastContactAt < RECOVERY_STALE_MS) return 'ok';
  if (now - resumedAt < RECOVERY_RESUME_GRACE_MS) return 'wait';
  if (now - lastInputAt < RECOVERY_USER_IDLE_MS) return 'busy';
  if (recentReloads(reloads, now).length >= RECOVERY_MAX_RELOADS) return 'limited';
  return 'probe';
}

export function recentReloads(reloads: readonly number[], now: number): number[] {
  return reloads.filter((at) => at <= now && now - at < RECOVERY_WINDOW_MS);
}

export function parseRecoveryRecord(raw: string | null): RecoveryRecord {
  const empty: RecoveryRecord = { reloads: [], last: null };
  if (!raw) return empty;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return empty;
    const record = value as Record<string, unknown>;
    const reloads = Array.isArray(record.reloads)
      ? record.reloads.filter((at): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0).slice(-10)
      : [];
    const last = record.last as Record<string, unknown> | null | undefined;
    const lastValid =
      last && typeof last.at === 'number' && last.reason === 'stale' && typeof last.offlineMs === 'number'
        ? { at: last.at, reason: 'stale' as const, offlineMs: Math.max(0, last.offlineMs), noted: last.noted === true }
        : null;
    return { reloads, last: lastValid };
  } catch {
    return empty;
  }
}

export function readRecoveryRecord(storage: Storage | null = safeLocalStorage()): RecoveryRecord {
  try {
    return parseRecoveryRecord(storage?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return { reloads: [], last: null };
  }
}

/** Notes a reload before it happens. False when nothing could be stored, and then no reload is done. */
export function noteRecoveryReload(now: number, offlineMs: number, storage: Storage | null = safeLocalStorage()): boolean {
  if (!storage) return false;
  const current = readRecoveryRecord(storage);
  const next: RecoveryRecord = {
    reloads: [...recentReloads(current.reloads, now), now],
    last: { at: now, reason: 'stale', offlineMs, noted: false },
  };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    // Without storage the limit could not be kept, so no reload either.
    return false;
  }
}

/**
 * The seconds this page was without Home Assistant before it reloaded itself,
 * when that reload was just now and Home Assistant was not told yet; else null.
 */
export function pendingRecoveryNote(now: number, storage: Storage | null = safeLocalStorage()): number | null {
  const last = readRecoveryRecord(storage).last;
  if (!last || last.noted || now < last.at || now - last.at > RECOVERY_NOTE_WINDOW_MS) return null;
  return Math.round(last.offlineMs / 1000);
}

/** Marks the last reload as told, so it is told once. */
export function markRecoveryNoted(storage: Storage | null = safeLocalStorage()) {
  if (!storage) return;
  const current = readRecoveryRecord(storage);
  if (!current.last) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...current, last: { ...current.last, noted: true } }));
  } catch {
    // Not stored: the note may go once more after the next reload, which is harmless.
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Whether Home Assistant answers at all, without signing in. */
export async function probeHomeAssistant(
  fetcher: typeof fetch = fetch,
  timeoutMs = RECOVERY_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const response = await fetcher(`${RECOVERY_PROBE_PATH}?recovery=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    // A tunnel or a proxy answers 5xx for an unreachable Home Assistant.
    return response.ok;
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Reloads the whole app: the Home Assistant page around the panel when Casa
 * UI runs inside it (its connection is what got stuck), else this page.
 */
export function reloadWholeApp(view: Window = window) {
  try {
    const top = view.top;
    if (top && top !== view) {
      top.location.reload();
      return;
    }
  } catch {
    // Another origin around this page: only this page can be reloaded.
  }
  view.location.reload();
}
