import { isDeviceRoute } from '../services/deviceProtocol';
import { getSafeStorage, safeGetItem, safeSetItem } from '../services/safeStorage';
import { isStandaloneRoute } from './standaloneRoutes';

/**
 * The page this device showed last, kept in this browser so a reload brings
 * it back: an update of Casa UI, a restart of Home Assistant or of the tablet
 * itself must not turn a baby monitor back into Home. The page is saved when
 * it changes and again every minute, so its age says whether the app was just
 * reloaded or was closed long ago.
 */

export const LAST_PAGE_STORAGE_KEY = 'casaui.lastPage.v1';
// A page saved within this long is a reload; an older one is a new visit,
// which starts on Home. A wall tablet always comes back to its page.
export const LAST_PAGE_RESUME_MS = 10 * 60_000;
export const LAST_PAGE_BEAT_MS = 60_000;

export type LastPage = {
  // The board's page, as a Casa UI route ("/rooms", "/media?tab=radio").
  page: string;
  // The view drawn over the board (the baby monitor), when one was open.
  standalone: string | null;
  at: number;
};

export function parseLastPage(text: string | null): LastPage | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Record<string, unknown> | null;
    if (!value || typeof value !== 'object' || !isDeviceRoute(value.page)) return null;
    if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
    return { page: value.page, standalone: isStandaloneRoute(value.standalone) ? value.standalone : null, at: value.at };
  } catch {
    return null;
  }
}

export function readLastPage(storage: Storage | null = getSafeStorage()): LastPage | null {
  return parseLastPage(safeGetItem(storage, LAST_PAGE_STORAGE_KEY));
}

export function saveLastPage(page: string, standalone: string | null, now: number, storage: Storage | null = getSafeStorage()) {
  // Outside the panel the page is a whole address, which the browser keeps itself.
  if (!isDeviceRoute(page)) return;
  safeSetItem(storage, LAST_PAGE_STORAGE_KEY, JSON.stringify({ page, standalone, at: now }));
}

/** What to open again at startup, or null to start on Home. */
export function pageToResume(saved: LastPage | null, now: number, always: boolean): LastPage | null {
  if (!saved) return null;
  if (!always && now - saved.at > LAST_PAGE_RESUME_MS) return null;
  return saved;
}

/**
 * The view to draw over the board again, or null. A document loaded straight
 * onto a view starts without the board, which mounts only when the user leaves
 * that view; the record still names the view then, and opening it again would
 * undo their Back.
 */
export function standaloneToResume(saved: LastPage, shown: string | null, entry: string | null): string | null {
  if (shown || entry) return null;
  return saved.standalone;
}
