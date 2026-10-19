import { useEffect, useState } from 'react';
import { fetchLastReported, LastReportedUnsupportedError } from '../../services/entityReports';
import type { HaApiCaller } from '../../services/haHistory';

// Asked again this often while the reading is on screen.
const REFRESH_MS = 60_000;

// Once Home Assistant says it has no such command (a Casa UI not yet
// restarted into the release that has it), nothing asks again until a reload.
let unsupported = false;

/** Forgets that the command was missing: for tests. */
export function resetLastReportedSupport() {
  unsupported = false;
}

/**
 * When the sensor last reported, as epoch milliseconds, asked when it is
 * shown and every minute after while the page is visible. Undefined while
 * unknown, or when this Home Assistant cannot tell.
 */
export function useLastReported(callApi: HaApiCaller | undefined, entityId: string | undefined): number | undefined {
  const [reported, setReported] = useState<{ entityId: string; at: number } | null>(null);
  useEffect(() => {
    if (!callApi || !entityId || unsupported) return undefined;
    let cancelled = false;
    const ask = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchLastReported(callApi, [entityId]).then(
        (answer) => {
          const at = answer.get(entityId);
          if (!cancelled && at !== undefined) setReported({ entityId, at });
        },
        (error: unknown) => {
          if (!(error instanceof LastReportedUnsupportedError)) return;
          unsupported = true;
          window.clearInterval(timer);
        },
      );
    };
    const timer = window.setInterval(ask, REFRESH_MS);
    ask();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callApi, entityId]);
  return reported && reported.entityId === entityId ? reported.at : undefined;
}
