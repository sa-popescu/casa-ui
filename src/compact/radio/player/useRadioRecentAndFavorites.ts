// Recently played stations, remembered on this device, and marking a station
// as a favourite in Music Assistant.
import { useCallback, useEffect, useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { getSafeStorage, safeSetItem } from '../../../services/safeStorage';
import { pushRecentStation, recentStationsFrom, withFavorite, type RadioStation } from '../radioModel';
import { RECENT_STORAGE_KEY } from './radioPlayerStorage';
import type { ApiCaller, RadioNotice, RadioStatus } from './radioPlayerTypes';

type RadioRecentAndFavoritesSources = {
  status: RadioStatus;
  station: RadioStation | null;
  stations: RadioStation[];
  recentUris: string[];
  setRecentUris: Dispatch<SetStateAction<string[]>>;
  setStations: Dispatch<SetStateAction<RadioStation[]>>;
  setStation: Dispatch<SetStateAction<RadioStation | null>>;
  callApiRef: RefObject<ApiCaller>;
  fetchStationsRef: RefObject<(manual: boolean) => void>;
  showNotice: (next: RadioNotice) => void;
};

export function useRadioRecentAndFavorites({
  status,
  station,
  stations,
  recentUris,
  setRecentUris,
  setStations,
  setStation,
  callApiRef,
  fetchStationsRef,
  showNotice,
}: RadioRecentAndFavoritesSources) {
  const stationUri = station?.uri ?? null;
  useEffect(() => {
    if (status !== 'playing' || !stationUri || recentUris[0] === stationUri) return;
    const next = pushRecentStation(recentUris, stationUri);
    setRecentUris(next);
    safeSetItem(getSafeStorage(), RECENT_STORAGE_KEY, JSON.stringify(next));
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentUris, stationUri, status]);
  const recent = useMemo(() => recentStationsFrom(recentUris, stations), [recentUris, stations]);

  // Shown at once; put back, with a word, if Music Assistant does not take it.
  const toggleFavorite = useCallback(
    (target: RadioStation) => {
      const favorite = !target.favorite;
      const apply = (value: boolean) => {
        setStations((current) => withFavorite(current, target.uri, value));
        setStation((current) =>
          current && current.uri === target.uri && current.favorite !== value ? { ...current, favorite: value } : current,
        );
      };
      apply(favorite);
      void callApiRef.current<unknown>(
        { type: 'casaui/radio/favorite', uri: target.uri, favorite },
        { reportError: false },
      )
        .catch(() => null)
        .then((result) => {
          if (result === null) {
            apply(!favorite);
            showNotice('favoriteFailed');
            return;
          }
          fetchStationsRef.current(false);
        });
    },
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showNotice],
  );

  return { recent, toggleFavorite };
}
