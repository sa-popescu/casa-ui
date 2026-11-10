// Home's view model, built again only when something Home shows has changed.
import { useMemo, useRef } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../types/ha';
import type { CompactHomeProps } from './compactHomeTypes';
import { buildHomeView, createHomeTileCache, selectHomeStates } from './homeViewModel';
import type { TileConnection } from './tileModel';

type HomeViewSources = Pick<CompactHomeProps, 'sections' | 'widgets' | 'states' | 'areas' | 'hiddenEntityIds'> & {
  connection: TileConnection;
};

export function useHomeView({ sections, widgets, states, areas, hiddenEntityIds, connection }: HomeViewSources) {
  const { t, formatNumber, locale } = useI18n();

  // Home Assistant sends every change in the house; Home is built again only
  // when one of the entities it shows changed, and then every tile but the
  // changed ones comes back from the cache as the same object.
  const homeStatesRef = useRef<HaEntityStateMap | undefined>(undefined);
  const homeStates = useMemo(() => {
    const selected = selectHomeStates(states, widgets, areas, homeStatesRef.current);
    homeStatesRef.current = selected;
    return selected;
  }, [areas, states, widgets]);
  // t and formatNumber change exactly when the language does, and the cached
  // tiles hold its words, so each language gets a cache of its own.
  const tileCache = useMemo(() => createHomeTileCache(locale), [locale]);

  const view = useMemo(
    () =>
      buildHomeView({
        sections,
        widgets,
        states: homeStates,
        areas,
        t,
        format: formatNumber,
        hiddenEntityIds,
        connection,
        cache: tileCache,
      }),
    [areas, connection, formatNumber, hiddenEntityIds, homeStates, sections, t, tileCache, widgets],
  );

  return { homeStates, view };
}
