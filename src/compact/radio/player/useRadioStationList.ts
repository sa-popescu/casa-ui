// The station list: asking Home Assistant for it, asking again when it did
// not arrive or its logos are still being fetched.
import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { parseLogosPending, parseRadioStations, reconnectDelay, type RadioStation } from '../radioModel';
import { LOGO_REFRESH_MS, MAX_LIST_RETRIES, MAX_LOGO_REFRESHES, clearTimer } from './radioPlayerTimings';
import type { ApiCaller, RadioContextValue, TimerRef } from './radioPlayerTypes';

type RadioStationListSources = {
  connected: boolean;
  callApiRef: RefObject<ApiCaller>;
  stationsStatusRef: RefObject<RadioContextValue['stationsStatus']>;
  noticeTimerRef: TimerRef;
  setStations: Dispatch<SetStateAction<RadioStation[]>>;
  setStationsStatus: Dispatch<SetStateAction<RadioContextValue['stationsStatus']>>;
};

export function useRadioStationList({
  connected,
  callApiRef,
  stationsStatusRef,
  noticeTimerRef,
  setStations,
  setStationsStatus,
}: RadioStationListSources) {
  // Home Assistant fetches logos in the background the first time; while it
  // does, the list is asked for again a few times so they appear by themselves.
  const logoRefreshesRef = useRef(0);
  const logoTimerRef = useRef<number | null>(null);
  const listRetriesRef = useRef(0);
  const listRetryTimerRef = useRef<number | null>(null);
  const fetchStationsRef = useRef<(manual: boolean) => void>(() => undefined);
  // `manual`: asked for by the user or the page, so it shows as loading and
  // starts the automatic retries afresh. The retries themselves stay quiet.
  const fetchStations = useCallback(
    (manual: boolean) => {
      if (!connected) return;
      if (manual) {
        listRetriesRef.current = 0;
        clearTimer(listRetryTimerRef);
        setStationsStatus((current) => (current === 'ready' ? current : 'loading'));
      }
      void callApiRef.current<unknown>({ type: 'casaui/radio/stations' }, { reportError: false })
        .catch(() => null)
        .then((result) => {
          if (result === null) {
            setStationsStatus((current) => (current === 'ready' ? current : 'error'));
            // Only a list that never arrived is retried; a failed logo
            // refresh keeps the list it has.
            if (stationsStatusRef.current !== 'ready' && listRetriesRef.current < MAX_LIST_RETRIES) {
              const delay = reconnectDelay(listRetriesRef.current);
              listRetriesRef.current += 1;
              clearTimer(listRetryTimerRef);
              listRetryTimerRef.current = window.setTimeout(() => {
                listRetryTimerRef.current = null;
                fetchStationsRef.current(false);
              }, delay);
            }
            return;
          }
          listRetriesRef.current = 0;
          setStations(parseRadioStations(result));
          setStationsStatus('ready');
          if (parseLogosPending(result) > 0 && logoRefreshesRef.current < MAX_LOGO_REFRESHES) {
            logoRefreshesRef.current += 1;
            clearTimer(logoTimerRef);
            logoTimerRef.current = window.setTimeout(() => {
              logoTimerRef.current = null;
              fetchStationsRef.current(false);
            }, LOGO_REFRESH_MS);
          }
        });
    },
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connected],
  );
  fetchStationsRef.current = fetchStations;
  const loadStations = useCallback(() => fetchStations(true), [fetchStations]);

  // Home Assistant back after the list failed: ask again straight away.
  useEffect(() => {
    if (connected && stationsStatusRef.current === 'error') fetchStations(true);
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, fetchStations]);

  useEffect(
    () => () => {
      clearTimer(logoTimerRef);
      clearTimer(listRetryTimerRef);
      clearTimer(noticeTimerRef);
    },
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return { fetchStationsRef, loadStations };
}
