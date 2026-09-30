import { COMMAND_TIMEOUTS } from '../../../components/dashboard/mainboard/commandFeedbackModel';
import type { HaCoordinatedCommand } from '../../../components/dashboard/mainboard/useDeviceCommands';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../../types/ha';
import type { HomeGroup, HomeTile } from '../homeViewModel';
import { describeTile, type TileConnection, type Translate } from '../tileModel';
import { isLightLikeEntity } from './lightLike';

/**
 * Home's "Lights" panel: every light Home Assistant knows and every switch
 * that drives a lamp (an LED strip on a smart plug), whether or not Home has
 * a card for it, grouped by room as the registry places it, with how many
 * are on.
 */

export type LightItem = {
  tile: HomeTile;
  // A card on Home stands for it; otherwise its widget exists only here.
  hasCard: boolean;
  // 0 to 100 while the light is on and reports it.
  brightness?: number;
};

export type LightsRoom = {
  // The area id, or '' for the lights no room claims.
  id: string;
  title: string;
  areaId: string | null;
  lights: LightItem[];
  on: number;
};

export type LightsPanelModel = {
  rooms: LightsRoom[];
  total: number;
  on: number;
  // The lights that are on and answering: what "all off" turns off.
  onWidgets: Widget[];
};

export type LightsRegistry = {
  entities: readonly HaEntityRegistryEntry[];
  devices: readonly HaDeviceRegistryEntry[];
};

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

type CachedLight = { entity: MockEntityState | undefined; connection: TileConnection; tile: HomeTile };

// The lights without a card, described once per state they are in, so a
// change in one leaves the others as the same objects (and their buttons
// undrawn). Emptied when the language changes, since the words do.
export type LightsCache = { tiles: Map<string, CachedLight>; locale?: string };

export function createLightsCache(): LightsCache {
  return { tiles: new Map() };
}

/** A switch on a Home card that drives a lamp. */
export function isLightLikeSwitch(widget: Widget, entity: MockEntityState | undefined): boolean {
  return widget.kind === 'switch' && isLightLikeEntity(widget.entityId, entity, widget.title || undefined);
}

export function isLightTile(tile: HomeTile, entity: MockEntityState | undefined): boolean {
  return tile.widget.kind === 'light' || isLightLikeSwitch(tile.widget, entity);
}

function isLit(tile: HomeTile) {
  return tile.presentation.isOn && !tile.presentation.unavailable;
}

function friendlyName(entity: MockEntityState | undefined, entityId: string) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

// The widget a light without a card is switched and described through, as the
// board's entity detail makes one (transient:<entity id>).
function transientWidget(entityId: string, entity: MockEntityState | undefined): Widget {
  const id = `transient:${entityId}`;
  return {
    id,
    kind: entityId.startsWith('switch.') ? 'switch' : 'light',
    title: friendlyName(entity, entityId),
    entityId,
    status: entity?.state ?? '',
    isOn: entity?.state === 'on',
    layout: { i: id, x: 0, y: 0, w: 1, h: 1 },
  };
}

export type BuildLightsPanelInput = {
  groups: readonly HomeGroup[];
  states: MockEntityStateMap;
  areas?: readonly HaArea[];
  // Without it (or before it arrives) only the lights on Home's cards show,
  // since which entities are settings or diagnostics is not known yet.
  registry?: LightsRegistry;
  // Hidden or disabled in Home Assistant.
  hiddenEntityIds?: ReadonlySet<string>;
  t: Translate;
  format: FormatNumber;
  connection?: TileConnection;
  cache?: LightsCache;
  // "Fără cameră".
  noRoomTitle?: string;
  locale?: string;
};

export function buildLightsPanel({
  groups,
  states,
  areas = [],
  registry,
  hiddenEntityIds,
  t,
  format,
  connection = 'connected',
  cache,
  noRoomTitle = '',
  locale,
}: BuildLightsPanelInput): LightsPanelModel {
  // The lights on Home's cards, in Home's order, with the room of their card.
  type Card = { tile: HomeTile; groupIndex: number; position: number; group: HomeGroup };
  const cards = new Map<string, Card>();
  groups.forEach((group, groupIndex) => {
    group.tiles.forEach((tile, position) => {
      const entityId = tile.widget.entityId;
      if (cards.has(entityId) || !isLightTile(tile, states[entityId])) return;
      cards.set(entityId, { tile, groupIndex, position, group });
    });
  });

  const knowsRegistry = Boolean(registry && registry.entities.length > 0);
  const entries = new Map((registry?.entities ?? []).map((entry) => [entry.entityId, entry]));
  const deviceAreas = new Map((registry?.devices ?? []).map((device) => [device.id, device.areaId]));
  const areaNames = new Map(areas.map((area) => [area.area_id, area.name]));
  // A room keeps the name its section has on Home, which the owner may have changed.
  const sectionTitles = new Map<string, string>();
  for (const group of groups) {
    if (group.areaId && !sectionTitles.has(group.areaId)) sectionTitles.set(group.areaId, group.title);
  }

  const entityIds = new Set(cards.keys());
  if (knowsRegistry) {
    for (const [entityId, entity] of Object.entries(states)) {
      const isLight = entityId.startsWith('light.') || isLightLikeEntity(entityId, entity);
      if (!isLight || hiddenEntityIds?.has(entityId)) continue;
      const entry = entries.get(entityId);
      if (entry?.hiddenBy || entry?.disabledBy || entry?.entityCategory) continue;
      entityIds.add(entityId);
    }
  }

  const previous = cache && cache.locale === locale ? cache.tiles : undefined;
  const next = new Map<string, CachedLight>();
  const tileFor = (entityId: string): HomeTile => {
    const entity = states[entityId];
    const cached = previous?.get(entityId);
    if (cached && cached.entity === entity && cached.connection === connection) {
      next.set(entityId, cached);
      return cached.tile;
    }
    const widget = transientWidget(entityId, entity);
    const tile = { widget, presentation: describeTile(widget, entity, t, format, connection), wide: false };
    // A command in flight or just failed is timed: described afresh each build.
    if (!tile.presentation.command) next.set(entityId, { entity, connection, tile });
    return tile;
  };

  // `key` groups the lights: the area, or before the registry is known the
  // card's own section; '' is no room.
  type Placed = { item: LightItem; key: string; areaId: string | null; title: string; card?: Card };
  const placed: Placed[] = [];
  for (const entityId of entityIds) {
    const card = cards.get(entityId);
    const entry = entries.get(entityId);
    let key: string;
    let areaId: string | null;
    let title: string;
    if (knowsRegistry || !card) {
      // The entity's own room, else its device's.
      areaId = entry?.areaId || (entry?.deviceId ? deviceAreas.get(entry.deviceId) : undefined) || null;
      key = areaId ?? '';
      title = areaId ? sectionTitles.get(areaId) ?? areaNames.get(areaId) ?? areaId : noRoomTitle;
    } else {
      areaId = card.group.areaId;
      key = card.group.areaId ?? card.group.id;
      title = card.group.title;
    }
    const tile = card ? card.tile : tileFor(entityId);
    const brightness = states[entityId]?.brightness;
    const item: LightItem = isLit(tile) && typeof brightness === 'number' && brightness > 0
      ? { tile, hasCard: Boolean(card), brightness: Math.min(100, Math.round(brightness)) }
      : { tile, hasCard: Boolean(card) };
    placed.push({ item, key, areaId, title, card });
  }
  if (cache) {
    cache.tiles = next;
    cache.locale = locale;
  }

  // Rooms with a light on first, then Home's rooms in Home's order, then the
  // other rooms by name; the lights no room claims always last.
  const homeRank = new Map<string, number>();
  groups.forEach((group, index) => {
    const key = group.areaId ?? group.id;
    if (!homeRank.has(key)) homeRank.set(key, index);
  });
  const compare = (left: string, right: string) => left.localeCompare(right, locale);
  const rooms = new Map<string, LightsRoom & { card: Placed[]; rest: Placed[] }>();
  for (const light of placed) {
    let room = rooms.get(light.key);
    if (!room) {
      room = { id: light.key, title: light.title, areaId: light.areaId, lights: [], on: 0, card: [], rest: [] };
      rooms.set(light.key, room);
    }
    (light.card ? room.card : room.rest).push(light);
  }
  const lit = new Set([...rooms.values()].filter((room) => [...room.card, ...room.rest].some((light) => isLit(light.item.tile))).map((room) => room.id));
  const ordered = [...rooms.values()].sort((left, right) => {
    if (!left.id || !right.id) return left.id ? -1 : right.id ? 1 : 0;
    const litOrder = Number(lit.has(right.id)) - Number(lit.has(left.id));
    if (litOrder !== 0) return litOrder;
    const leftRank = homeRank.get(left.id);
    const rightRank = homeRank.get(right.id);
    if (leftRank !== undefined || rightRank !== undefined) {
      return (leftRank ?? Number.MAX_SAFE_INTEGER) - (rightRank ?? Number.MAX_SAFE_INTEGER) || compare(left.title, right.title);
    }
    return compare(left.title, right.title);
  });

  const result: LightsRoom[] = ordered.map((room) => {
    // Within a room: its cards in Home's order, then the rest by name.
    room.card.sort((left, right) => left.card!.groupIndex - right.card!.groupIndex || left.card!.position - right.card!.position);
    room.rest.sort((left, right) => compare(left.item.tile.presentation.name, right.item.tile.presentation.name));
    const lights = [...room.card, ...room.rest].map((light) => light.item);
    return { id: room.id, title: room.title, areaId: room.areaId, lights, on: lights.filter((light) => isLit(light.tile)).length };
  });
  const all = result.flatMap((room) => room.lights.map((light) => light.tile));
  const onWidgets = all.filter(isLit).map((tile) => tile.widget);
  return { rooms: result, total: all.length, on: onWidgets.length, onWidgets };
}

/**
 * The commands behind "all off" (and its undo, "back on"), and behind the
 * switch of a light that has no card: one per device, through the
 * coordinator, each confirmed by the state Home Assistant reports. turn_off
 * and turn_on rather than toggle, so a lamp someone switched a moment ago is
 * never switched back.
 */
export function lightsPowerCommands(entityIds: readonly string[], on: boolean, errorMessage: string): HaCoordinatedCommand[] {
  const service = on ? 'turn_on' : 'turn_off';
  const unique = [...new Set(entityIds.map((entityId) => entityId.trim()).filter(Boolean))];
  return unique.map((entityId) => {
    const domain = entityId.slice(0, entityId.indexOf('.'));
    const serviceDomain = domain === 'light' || domain === 'switch' || domain === 'input_boolean' ? domain : 'homeassistant';
    return {
      key: on ? 'lights-all-on' : 'lights-all-off',
      entityId,
      domain: serviceDomain,
      service,
      timeoutMs: domain === 'light' ? COMMAND_TIMEOUTS.light : COMMAND_TIMEOUTS.switch,
      confirmation: 'entity_state',
      confirm: (entity) => {
        const isOn = typeof entity?.toggleOn === 'boolean' ? entity.toggleOn : entity?.state === 'on';
        return isOn === on;
      },
      errorMessage,
    };
  });
}
