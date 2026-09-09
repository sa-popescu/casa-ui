/**
 * Fetch-on-expand history for a single entity.
 *
 * The `enabled` flag is the whole point: while a tile is collapsed this hook
 * issues nothing at all, so a page of twenty sensors costs zero requests until
 * the user actually opens one. Caching and in-flight de-duplication live in
 * services/haHistory.ts, shared across every consumer.
 */

import { useEffect, useRef, useState } from 'react';
import {
  fetchEntityHistory,
  HISTORY_DEFAULT_WINDOW_HOURS,
  type HaApiCaller,
  type HistoryPoint,
  type HistoryStatus,
} from '../services/haHistory';

export type UseEntityHistoryInput = {
  entityId?: string;
  /** Nothing is requested while this is false. Wire it to the expanded state. */
  enabled: boolean;
  onCallApi?: HaApiCaller;
  windowHours?: number;
};

export type EntityHistoryView = {
  /** `idle` means nothing has been asked for yet, which is not an error. */
  status: 'idle' | 'loading' | HistoryStatus;
  points: HistoryPoint[];
  /** Forces a fresh request, bypassing the cache. */
  reload: () => void;
};

export function useEntityHistory({
  entityId,
  enabled,
  onCallApi,
  windowHours = HISTORY_DEFAULT_WINDOW_HOURS,
}: UseEntityHistoryInput): EntityHistoryView {
  const [status, setStatus] = useState<EntityHistoryView['status']>('idle');
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  // Guards against a slow response for entity A landing after the user has
  // already expanded entity B.
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!enabled || !entityId || !onCallApi) {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    setStatus('loading');

    void fetchEntityHistory(onCallApi, entityId, {
      windowHours,
      force: reloadToken > 0,
    }).then((result) => {
      if (cancelled || seq !== requestSeqRef.current) return;
      setPoints(result.points);
      setStatus(result.status);
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, entityId, onCallApi, reloadToken, windowHours]);

  return {
    status,
    points,
    reload: () => setReloadToken((token) => token + 1),
  };
}

export default useEntityHistory;
