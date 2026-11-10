// What Home's hero needs: the few states it reads, the weather entity the
// owner chose, and a stable way to open the weather.
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { pickWeatherSection } from '../../services/weatherEntityRanking';
import type { DashboardSection } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type { CompactHomeProps } from './compactHomeTypes';
import { selectHeroStates } from './showcase/heroWeatherModel';

type HomeHeroSources = {
  homeStates: HaEntityStateMap;
  weatherEntityId: Parameters<typeof selectHeroStates>[1];
  sections: DashboardSection[];
  latestPropsRef: RefObject<CompactHomeProps>;
};

export function useHomeHero({ homeStates, weatherEntityId, sections, latestPropsRef }: HomeHeroSources) {
  // The hero reads the weather, the sun and the weather's own sensors; it is
  // drawn again only when one of those changed.
  const heroStatesRef = useRef<HaEntityStateMap | undefined>(undefined);
  const heroStates = useMemo(() => {
    const selected = selectHeroStates(homeStates, weatherEntityId, heroStatesRef.current);
    heroStatesRef.current = selected;
    return selected;
  }, [homeStates, weatherEntityId]);
  const preferredWeatherEntityId = useMemo(() => pickWeatherSection(sections)?.weatherEntityId?.trim() || undefined, [sections]);
  const openWeather = useCallback(() => latestPropsRef.current.onOpenWeather(), [latestPropsRef]);

  return { heroStates, preferredWeatherEntityId, openWeather };
}
