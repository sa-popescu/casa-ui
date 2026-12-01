// The compact Home page, and the entry of its lazily loaded chunk
// (loadCompactHome.ts). It puts the parts together: the hooks beside this
// file hold the view model and the state, sections/ holds the components.
//
// The imports keep the order the stylesheets must load in (shell, search,
// detail, tablet, then Home's own), so a part that brings a stylesheet is
// imported where its stylesheet used to come.
import { useMemo, useRef, useState } from 'react';
import { SectionHeader, TileGrid } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { CompactHomeProps } from './compactHomeTypes';
import { HomePhoneActions } from './sections/HomePhoneActions';
import type { HomeTile } from './homeViewModel';
import { useHomeView } from './useHomeView';
import { HomeSearch } from './HomeSearch';
import { PeopleSheet } from './PeopleSheet';
import { useHomeSearchSheet } from './useHomeSearchSheet';
import { HomeDeskActions } from './sections/HomeDeskActions';
import { useWallTabletShell } from '../tablet/wallTabletShell';
import { useHomeHero } from './useHomeHero';
import { HomeGlance } from './showcase/HomeGlance';
import { HomeHero } from './showcase/HomeHero';
import { LightsPanel } from './showcase/LightsPanel';
import { useHomeLights } from './useHomeLights';
import { HiddenGroup } from './sections/HiddenGroup';
import { HomeEditBar } from './sections/HomeEditBar';
import { RoomGroup } from './sections/RoomGroup';
import { TileFor } from './sections/TileFor';
import { useTileActions } from './useTileActions';
import './search.css';
import '../shell/shell.css';
import './home.css';
import './showcase/showcase.css';

// Rooms draws its devices with Home's tile and imports it from this file on
// purpose: the import also brings the stylesheets above, which the tile needs
// on a Rooms page opened before Home was ever loaded.
export { TileFor };

// The compact Home: a hero with the clock, the greeting and the weather, the
// lights by room, a glance at the house and its modes, then what is pinned,
// what else is on, and every room as a header and a grid of tiles. Drawn from
// the saved layout the generator writes, so it keeps the same persistence,
// commands and detail views.
export function CompactHome(props: CompactHomeProps) {
  const { t, formatDate } = useI18n();
  const { sections, widgets, states, areas, editing, hiddenEntityIds, lightRegistry, connection = 'connected' } = props;
  // On a wall tablet, editing starts only after a long press (or from Settings).
  const wallTablet = useWallTabletShell();

  const { homeStates, view } = useHomeView({ sections, widgets, states, areas, hiddenEntityIds, connection });

  // The board's handlers are new functions on each of its renders; the hooks
  // below get this ref and call the latest through it.
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;
  const tileActions = useTileActions(latestPropsRef, connection);

  const [isPeopleOpen, setIsPeopleOpen] = useState(false);
  // The layer at the top of the page the hero draws the weather into.
  const [sceneSlot, setSceneSlot] = useState<HTMLDivElement | null>(null);
  const { isSearchOpen, setIsSearchOpen, openSearch, pageRef, searchButtonRef } = useHomeSearchSheet(editing.isEditing);

  const today = formatDate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' });

  const { heroStates, preferredWeatherEntityId, openWeather } = useHomeHero({
    homeStates,
    weatherEntityId: view.weatherEntityId,
    sections,
    latestPropsRef,
  });
  const { lights, lightsActions, setLightsPower, onNow } = useHomeLights({
    view,
    homeStates,
    areas,
    hiddenEntityIds,
    lightRegistry,
    connection,
    latestPropsRef,
  });

  const lightsPanel = (
    <LightsPanel model={lights} actions={lightsActions} onSetPower={setLightsPower} compact={props.isPhone} />
  );

  const roomTitleByWidgetId = useMemo(
    () => new Map(view.groups.flatMap((group) => group.tiles.map((tile) => [tile.widget.id, group.title] as const))),
    [view.groups],
  );
  const labelFor = (tile: HomeTile) => roomTitleByWidgetId.get(tile.widget.id);

  return (
    <div className="cx-page cx-home-page" data-phone={props.isPhone || undefined} data-testid="compact-home" ref={pageRef}>
      <div className="cx-home-scene-slot" ref={setSceneSlot} aria-hidden="true" />
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('compact.home.title')}</h1>
          {/* The hero says the date; while it is away (editing) the header does. */}
          {props.placeLabel || editing.isEditing ? (
            <span className="cx-page__subtitle">
              {props.placeLabel ? props.placeLabel : today.charAt(0).toUpperCase() + today.slice(1)}
            </span>
          ) : null}
        </div>
        {props.isPhone ? (
          <HomePhoneActions
            onOpenBaby={props.onOpenBaby}
            activityBadge={props.activityBadge}
            onOpenActivity={props.onOpenActivity}
            user={props.user}
            searchButtonRef={searchButtonRef}
            onOpenSearch={openSearch}
          />
        ) : (
          <HomeDeskActions editing={editing} wallTabletActive={wallTablet.active} searchButtonRef={searchButtonRef} onOpenSearch={openSearch} />
        )}
      </header>

      {editing.isEditing ? (
        <HomeEditBar editing={editing} />
      ) : (
        // The showcase: the hero as a band across the top, then the lights,
        // what the house is like (the glance row) and its modes. One column
        // everywhere. On a phone the glance row is a strip of pills and the
        // lights come after the modes, folded to the ones that are on.
        <div className="cx-home-showcase">
          <div className="cx-home-showcase__grid">
            <HomeHero
              userName={props.user.name}
              weatherEntityId={view.weatherEntityId}
              preferredWeatherEntityId={preferredWeatherEntityId}
              heroStates={heroStates}
              unit={view.weatherUnit}
              connected={connection === 'connected'}
              callApi={props.callApi}
              onOpenWeather={openWeather}
              compact={props.isPhone}
              sceneSlot={sceneSlot}
            />
            <div className="cx-home-side">
              {props.isPhone ? null : lightsPanel}
              <HomeGlance
                view={view}
                states={homeStates}
                areas={areas}
                attentionItems={props.attentionItems}
                power={props.power}
                family={props.family}
                agenda={props.agenda}
                onOpenPeople={() => setIsPeopleOpen(true)}
                onOpenActivity={props.onOpenActivity}
                onOpenRoom={props.onOpenRoom}
              />
              {props.calendar}
              {props.modes}
              {/* A phone reads the summary and the modes first, then what is lit. */}
              {props.isPhone ? lightsPanel : null}
            </div>
          </div>
        </div>
      )}

      {!editing.isEditing && view.pinned.length > 0 ? (
        <section className="cx-home-group" aria-labelledby="cx-home-pinned">
          <SectionHeader id="cx-home-pinned" title={t('compact.home.pinned')} />
          <TileGrid label={t('compact.home.pinned')}>
            {view.pinned.map((tile) => <TileFor key={`pinned-${tile.widget.id}`} tile={tile} props={tileActions} context={labelFor(tile)} />)}
          </TileGrid>
        </section>
      ) : null}

      {!editing.isEditing && onNow.length > 0 ? (
        <section className="cx-home-group" aria-labelledby="cx-home-on-now">
          <SectionHeader id="cx-home-on-now" title={t('compact.home.onNow')} meta={String(onNow.length)} />
          <TileGrid label={t('compact.home.onNow')}>
            {onNow.map((tile) => <TileFor key={`on-${tile.widget.id}`} tile={tile} narrow props={tileActions} context={labelFor(tile)} />)}
          </TileGrid>
        </section>
      ) : null}

      {view.groups.length === 0 ? (
        <p className="cx-home-empty">{t('compact.home.empty')}</p>
      ) : (
        <div className="cx-home-rooms">
          {view.groups.map((group) => <RoomGroup key={group.id} group={group} props={props} tileActions={tileActions} />)}
          {editing.isEditing && view.hidden.length > 0 ? (
            <HiddenGroup tiles={view.hidden} editing={editing} />
          ) : null}
        </div>
      )}

      <PeopleSheet open={isPeopleOpen} onClose={() => setIsPeopleOpen(false)} states={states} />

      <HomeSearch
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        groups={view.groups}
        onOpenDevice={props.onOpenTile}
        onOpenRoom={props.onOpenRoom}
      />
    </div>
  );
}

export default CompactHome;
