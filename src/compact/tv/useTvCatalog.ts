import { useCallback, useEffect, useRef, useState } from 'react';
import { loadTvChannels, loadTvGuide, type TvRequestFailure } from './tvApi';
import type { TvChannel, TvGuideEntry } from './tvModel';
import type { TvRelay } from './tvRelay';

/**
 * The channel list and what is on now, from the DigiTV add-on through the
 * relay. The list is asked for once per visit, on "Try again", and when Home
 * Assistant comes back after it was offline; the guide every few minutes and
 * whenever the page comes back into view.
 */

export type TvCatalogState =
  | { status: 'loading' }
  | { status: 'ready'; channels: TvChannel[] }
  | { status: TvRequestFailure };

const GUIDE_REFRESH_MS = 3 * 60_000;

export function useTvCatalog(relay: TvRelay, connected: boolean) {
  const [catalog, setCatalog] = useState<TvCatalogState>({ status: 'loading' });
  const [guide, setGuide] = useState<Map<string, TvGuideEntry>>(() => new Map());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setCatalog({ status: 'loading' });
    loadTvChannels(relay, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch(() => {
        // Aborted: a newer request or the page closing took over.
      });
    return () => controller.abort();
  }, [attempt, relay]);

  // Offline because Home Assistant was: try again the moment it is back.
  const offlineRef = useRef(false);
  offlineRef.current = catalog.status === 'offline';
  const wasConnectedRef = useRef(connected);
  useEffect(() => {
    const cameBack = connected && !wasConnectedRef.current;
    wasConnectedRef.current = connected;
    if (cameBack && offlineRef.current) setAttempt((value) => value + 1);
  }, [connected]);

  const ready = catalog.status === 'ready';
  useEffect(() => {
    if (!ready) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      loadTvGuide(relay, controller.signal)
        .then((next) => {
          if (next && !controller.signal.aborted) setGuide(next);
        })
        .catch(() => undefined);
    };
    refresh();
    const interval = window.setInterval(refresh, GUIDE_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [ready, relay]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  return { catalog, guide, reload };
}

// The clock the tiles read programme progress from, ticking twice a minute.
export function useTvClock(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(interval);
  }, [intervalMs]);
  return now;
}
