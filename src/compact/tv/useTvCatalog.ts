import { useCallback, useEffect, useRef, useState } from 'react';
import { loadTvChannels, loadTvGuide, type TvRequestFailure } from './tvApi';
import type { TvChannel, TvConfig, TvGuideEntry } from './tvModel';

/**
 * The channel list and what is on now, from the DigiTV service. The list is
 * asked for once per visit (and on "Try again"); the guide every few minutes
 * and whenever the page comes back into view.
 */

export type TvCatalogState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; channels: TvChannel[] }
  | { status: TvRequestFailure };

const GUIDE_REFRESH_MS = 3 * 60_000;

export function useTvCatalog(config: TvConfig | null) {
  const [catalog, setCatalog] = useState<TvCatalogState>({ status: config ? 'loading' : 'idle' });
  const [guide, setGuide] = useState<Map<string, TvGuideEntry>>(() => new Map());
  const [attempt, setAttempt] = useState(0);
  const configRef = useRef(config);
  configRef.current = config;

  // Favourites change the settings object too; only the service matters here.
  const baseUrl = config?.baseUrl ?? null;
  const token = config?.token ?? null;

  useEffect(() => {
    const current = configRef.current;
    if (!baseUrl || !token || !current) {
      setCatalog({ status: 'idle' });
      return undefined;
    }
    const controller = new AbortController();
    setCatalog({ status: 'loading' });
    loadTvChannels(current, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch(() => {
        // Aborted: a newer request or the page closing took over.
      });
    return () => controller.abort();
  }, [attempt, baseUrl, token]);

  const ready = catalog.status === 'ready';
  useEffect(() => {
    const current = configRef.current;
    if (!ready || !current) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      loadTvGuide(current, controller.signal)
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
  }, [ready, baseUrl, token]);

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
