// The Lights panel of Home: its model, its actions, and the "On now" row
// without the lights the panel already lists.
import { useCallback, useMemo, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type { CompactHomeProps } from './compactHomeTypes';
import type { buildHomeView } from './homeViewModel';
import type { LightsActions } from './showcase/LightsPanel';
import { buildLightsPanel, createLightsCache } from './showcase/lightsModel';
import type { TileConnection } from './tileModel';

type HomeLightsSources = Pick<CompactHomeProps, 'areas' | 'hiddenEntityIds' | 'lightRegistry'> & {
  view: ReturnType<typeof buildHomeView>;
  homeStates: HaEntityStateMap;
  connection: TileConnection;
  latestPropsRef: RefObject<CompactHomeProps>;
};

export function useHomeLights({ view, homeStates, areas, hiddenEntityIds, lightRegistry, connection, latestPropsRef }: HomeLightsSources) {
  const { t, formatNumber, locale } = useI18n();

  // Every light on Home's cards, by room, for the Lights panel. "On now"
  // leaves them to it and lists what else is on.
  const [lightsCache] = useState(createLightsCache);
  const lights = useMemo(
    () =>
      buildLightsPanel({
        groups: view.groups,
        states: homeStates,
        areas,
        registry: lightRegistry,
        hiddenEntityIds,
        t,
        format: formatNumber,
        connection,
        cache: lightsCache,
        noRoomTitle: t('homeLights.noRoom'),
        locale,
      }),
    [areas, connection, formatNumber, hiddenEntityIds, homeStates, lightRegistry, lightsCache, locale, t, view.groups],
  );
  const lightsActions = useMemo<LightsActions>(
    () => ({
      connection,
      // A light with a card switches like its tile; one without, through the
      // coordinated turn_on / turn_off of the batch command, and its detail
      // opens from its entity.
      onToggle: (widget, hasCard, isOn) => {
        const current = latestPropsRef.current;
        if (hasCard || !current.onSetLightsPower) current.onToggleTile(widget);
        else current.onSetLightsPower([widget], !isOn);
      },
      onOpen: (widget, hasCard) => {
        const current = latestPropsRef.current;
        if (!hasCard && current.onOpenEntity) current.onOpenEntity(widget.entityId);
        else current.onOpenTile(widget);
      },
    }),
    [connection, latestPropsRef],
  );
  const setLightsPower = useCallback((targets: Widget[], on: boolean) => {
    const current = latestPropsRef.current;
    if (current.onSetLightsPower) {
      current.onSetLightsPower(targets, on);
      return;
    }
    targets.forEach((widget) => current.onToggleTile(widget));
  }, [latestPropsRef]);
  const onNow = useMemo(() => {
    const lightIds = new Set(lights.rooms.flatMap((room) => room.lights.map((light) => light.tile.widget.entityId)));
    return view.onNow.filter((tile) => !lightIds.has(tile.widget.entityId));
  }, [lights, view.onNow]);

  return { lights, lightsActions, setLightsPower, onNow };
}
