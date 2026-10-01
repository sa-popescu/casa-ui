import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { isEntityUnavailable } from '../../services/entityAvailability';
import { pickWeatherEntityId, pickWeatherSection } from '../../services/weatherEntityRanking';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/dashboardGenerator';
import { isOutdoorArea } from './outdoorArea';
import { isLightLikeEntity } from './showcase/lightLike';
import { countPeople, listPeople } from './peopleModel';
import { describeTile, roomReadingKind, type TilePresentation, type TileConnection, type Translate } from './tileModel';

export type HomeTile = {
  widget: Widget;
  presentation: TilePresentation;
  // Two columns: set by the user, or by default for climate.
  wide: boolean;
};

export type HomeGroup = {
  id: string;
  title: string;
  areaId: string | null;
  // "23,6° · 41%": the room's own climate readings.
  readings: string[];
  tiles: HomeTile[];
  unavailableCount: number;
};

export type HomeView = {
  pinned: HomeTile[];
  onNow: HomeTile[];
  groups: HomeGroup[];
  // Cards the owner hid, listed in edit mode to show them again.
  hidden: HomeTile[];
  weatherEntityId: string | null;
  // The unit the weather card is set to show, for the outside chip.
  weatherUnit?: 'C' | 'F';
  people: { home: number; total: number } | null;
  indoor: { temperature?: string; humidity?: string } | null;
};

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

type CachedTile = { widget: Widget; entity: HaEntityState | undefined; connection: TileConnection; tile: HomeTile };

// The tiles of the last build, reused while their card, their entity and the
// connection are the very same objects: an event about one lamp leaves every
// other tile as it was, so React.memo can skip drawing it again. Made per
// language, since a tile's words depend on it: `locale` records which one.
export type HomeTileCache = { locale?: string; tiles: Map<string, CachedTile> };

export function createHomeTileCache(locale?: string): HomeTileCache {
  return { locale, tiles: new Map() };
}

export type HomeViewInput = {
  sections: DashboardSection[];
  widgets: Widget[];
  states: HaEntityStateMap;
  areas: HaArea[];
  t: Translate;
  format: FormatNumber;
  // Entities Home Assistant hides or disables; their cards are left out.
  hiddenEntityIds?: ReadonlySet<string>;
  connection?: TileConnection;
  cache?: HomeTileCache;
};

// The widget types that stand for something a person switches on. Readings and
// cameras never appear under "on now", nor a water heater (on all day by
// design), a valve (like a cover) or a script that is only briefly running.
const SWITCHABLE_KINDS = new Set(['light', 'switch', 'fan', 'climate', 'media', 'cover', 'vacuum', 'humidifier', 'siren']);

const STACK_KINDS = new Set(['stack-vertical', 'stack-horizontal', 'stack-grid']);

function byLayout(left: { layout: { x: number; y: number } }, right: { layout: { x: number; y: number } }) {
  return left.layout.y - right.layout.y || left.layout.x - right.layout.x;
}

function areaIdOfSection(section: DashboardSection): string | null {
  return section.id.startsWith(GENERATED_SECTION_ID_PREFIX)
    ? section.id.slice(GENERATED_SECTION_ID_PREFIX.length)
    : null;
}

function numericState(states: HaEntityStateMap, entityId: string | null | undefined): number | undefined {
  if (!entityId) return undefined;
  const entity = states[entityId];
  if (!entity || isEntityUnavailable(entityId, entity.state)) return undefined;
  const value = typeof entity.numericValue === 'number' ? entity.numericValue : Number(entity.state);
  return Number.isFinite(value) ? value : undefined;
}

function isWide(widget: Widget, presentation: TilePresentation): boolean {
  if (typeof widget.compactWide === 'boolean') return widget.compactWide;
  return widget.kind === 'climate' && !presentation.unavailable;
}

// Builds what the compact Home shows from the saved layout: the rooms the
// generator wrote (one stack per area) and any stack the user made, in their
// saved order, with each device described for a tile. Temperature and humidity
// readings go to the room's header rather than taking a tile each.
export function buildHomeView({
  sections,
  widgets: allWidgets,
  states,
  areas,
  t,
  format,
  hiddenEntityIds,
  connection = 'connected',
  cache,
}: HomeViewInput): HomeView {
  const availableWidgets = hiddenEntityIds && hiddenEntityIds.size > 0
    ? allWidgets.filter((widget) => !hiddenEntityIds.has(widget.entityId))
    : allWidgets;
  const widgets = availableWidgets.filter((widget) => !widget.compactHidden);
  const areaById = new Map(areas.map((area) => [area.area_id, area]));
  const previousTiles = cache?.tiles;
  const nextTiles = new Map<string, CachedTile>();
  const tileOf = (widget: Widget): HomeTile => {
    const entity = states[widget.entityId];
    const cached = previousTiles?.get(widget.id);
    if (cached && cached.widget === widget && cached.entity === entity && cached.connection === connection) {
      nextTiles.set(widget.id, cached);
      return cached.tile;
    }
    const presentation = describeTile(widget, entity, t, format, connection);
    const tile = { widget, presentation, wide: isWide(widget, presentation) };
    // A command in flight or just failed is timed: described afresh each build.
    if (!presentation.command) nextTiles.set(widget.id, { widget, entity, connection, tile });
    return tile;
  };
  const formatTemperature = (value: number) => `${format(value, { maximumFractionDigits: 1 })}°`;
  const formatPercent = (value: number) => `${format(value, { maximumFractionDigits: 0 })}%`;

  const groups: HomeGroup[] = [];
  const indoorTemperatures: number[] = [];
  const indoorHumidities: number[] = [];

  const stackSections = sections.filter((section) => STACK_KINDS.has(section.kind)).sort(byLayout);
  for (const section of stackSections) {
    const members = widgets.filter((widget) => widget.parentSectionId === section.id && widget.kind !== 'members').sort(byLayout);
    const areaId = areaIdOfSection(section);
    const area = areaId ? areaById.get(areaId) : undefined;

    let temperatureValue = numericState(states, area?.temperature_entity_id);
    let humidityValue = numericState(states, area?.humidity_entity_id);
    const tiles: HomeTile[] = [];
    let unavailableCount = 0;

    for (const widget of members) {
      const reading = roomReadingKind(widget, states[widget.entityId]);
      if (reading) {
        const value = numericState(states, widget.entityId);
        if (reading === 'temperature' && temperatureValue === undefined) temperatureValue = value;
        if (reading === 'humidity' && humidityValue === undefined) humidityValue = value;
        if (value !== undefined) continue;
      }
      const tile = tileOf(widget);
      if (tile.presentation.unavailable) unavailableCount += 1;
      tiles.push(tile);
    }

    const readings = [
      temperatureValue !== undefined ? formatTemperature(temperatureValue) : null,
      humidityValue !== undefined ? formatPercent(humidityValue) : null,
    ].filter((value): value is string => Boolean(value));
    // A garden or a terrace keeps its readings in its own header; they are
    // the weather, not the home, so the indoor average leaves them out.
    if (!isOutdoorArea(area)) {
      if (temperatureValue !== undefined) indoorTemperatures.push(temperatureValue);
      if (humidityValue !== undefined) indoorHumidities.push(humidityValue);
    }

    if (tiles.length === 0 && readings.length === 0) continue;
    groups.push({
      id: section.id,
      title: section.title?.trim() || area?.name || t('compact.home.untitledGroup'),
      areaId: areaId ?? null,
      readings,
      tiles,
      unavailableCount,
    });
  }

  // Devices placed straight on the old canvas, outside any stack.
  const looseTiles = widgets
    .filter((widget) => !widget.parentSectionId && widget.kind !== 'members')
    .sort(byLayout)
    .map(tileOf);
  if (looseTiles.length > 0) {
    groups.push({
      id: 'loose',
      title: t('compact.home.otherDevices'),
      areaId: null,
      readings: [],
      tiles: looseTiles,
      unavailableCount: looseTiles.filter((tile) => tile.presentation.unavailable).length,
    });
  }

  const allTiles = groups.flatMap((group) => group.tiles);
  const seenOn = new Set<string>();
  // A player counts only while it plays (its tile is "on" only then), not
  // while it sits idle or paused.
  const onNow = allTiles.filter((tile) => {
    if (!SWITCHABLE_KINDS.has(tile.widget.kind) || !tile.presentation.isOn || tile.presentation.unavailable) return false;
    if (tile.widget.kind === 'cover') return false;
    if (seenOn.has(tile.widget.entityId)) return false;
    seenOn.add(tile.widget.entityId);
    return true;
  });
  const seenPinned = new Set<string>();
  const pinned = allTiles.filter((tile) => {
    if (!tile.widget.isFavorite || seenPinned.has(tile.widget.entityId)) return false;
    seenPinned.add(tile.widget.entityId);
    return true;
  });

  const people = countPeople(listPeople(states));

  // The same pick the weather detail makes (MainBoard's weatherConfigSection).
  const weatherSection = pickWeatherSection(sections);
  const weatherEntityId = pickWeatherEntityId(states, weatherSection?.weatherEntityId);
  const weatherUnit = weatherSection?.weatherUnit;

  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const indoor = indoorTemperatures.length > 0 || indoorHumidities.length > 0
    ? {
        temperature: indoorTemperatures.length > 0 ? formatTemperature(average(indoorTemperatures)) : undefined,
        humidity: indoorHumidities.length > 0 ? formatPercent(average(indoorHumidities)) : undefined,
      }
    : null;

  const hidden = availableWidgets
    .filter((widget) => widget.compactHidden && widget.kind !== 'members')
    .map(tileOf)
    .sort((first, second) => first.presentation.name.localeCompare(second.presentation.name));

  if (cache) cache.tiles = nextTiles;
  return { pinned, onNow, groups, hidden, weatherEntityId, weatherUnit, people, indoor };
}

// The part of Home Assistant's states that Home reads: its cards' entities,
// the rooms' climate sensors, the people, the weather with its companion
// sensors (sensor.ride_forecast_* beside weather.ride_forecast, for the hero's extras),
// every light and lamp switch (for the Lights panel, card or not) and the sun.
// Built on each update and compared entity by entity with the previous
// selection, which comes back unchanged when the update was about something
// Home does not show (a power sensor on no card), so the view is not built
// again for it.
export function selectHomeStates(
  states: HaEntityStateMap,
  widgets: Widget[],
  areas: HaArea[],
  previous?: HaEntityStateMap,
): HaEntityStateMap {
  const selected: HaEntityStateMap = {};
  const take = (entityId: string | null | undefined) => {
    if (!entityId) return;
    const entity = states[entityId];
    if (entity) selected[entityId] = entity;
  };
  for (const widget of widgets) take(widget.entityId);
  for (const area of areas) {
    take(area.temperature_entity_id);
    take(area.humidity_entity_id);
  }
  take('sun.sun');
  const weatherPrefixes: string[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (entityId.startsWith('person.') || entityId.startsWith('weather.') || entityId.startsWith('light.')) selected[entityId] = entity;
    else if (isLightLikeEntity(entityId, entity)) selected[entityId] = entity;
    if (entityId.startsWith('weather.')) {
      const objectId = entityId.slice('weather.'.length);
      weatherPrefixes.push(`sensor.${objectId}_`, `binary_sensor.${objectId}_`);
    }
  }
  if (weatherPrefixes.length > 0) {
    for (const [entityId, entity] of Object.entries(states)) {
      if (weatherPrefixes.some((prefix) => entityId.startsWith(prefix))) selected[entityId] = entity;
    }
  }
  if (!previous) return selected;
  const keys = Object.keys(selected);
  if (keys.length !== Object.keys(previous).length) return selected;
  return keys.every((entityId) => previous[entityId] === selected[entityId]) ? previous : selected;
}
