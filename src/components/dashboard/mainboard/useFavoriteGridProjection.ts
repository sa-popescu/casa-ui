import { useCallback, useEffect, useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useHaRegistries } from '../../../hooks/useHaRegistries';
import type { HaEntityStore } from '../../../services/haEntityStore';
import {
  fallbackTitleFromEntityId,
  parseDeviceIdsByLabelIds,
  parseEntityIdsByDeviceIds,
  parseEntityIdsByLabelIds,
  parseFavoriteLabelIds,
  resolveWidgetKindFromEntityId,
} from '../../../services/haRegistryPresentation';
import type { HaRegistryKind } from '../../../services/haRegistryService';
import type { DashboardSection, GridItem, Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import { hasFavoriteGridProjection, resolveFavoriteGridTargetSectionId } from '../favoriteGridPlacement';
import { findFirstFreePosition, intersects, sameLayout } from './widgetGridGeometry';
import {
  CAMERA_WIDGET_MIN_HEIGHT,
  CLIMATE_WIDGET_HEIGHT,
  CLIMATE_WIDGET_WIDTH,
  COVER_WIDGET_MIN_HEIGHT,
  COVER_WIDGET_MIN_WIDTH,
  LIGHT_WIDGET_HEIGHT_OFF,
  LOCK_WIDGET_MIN_HEIGHT,
  MEDIA_WIDGET_MIN_HEIGHT,
  MEDIA_WIDGET_MIN_WIDTH,
  VACUUM_WIDGET_DEFAULT_HEIGHT,
  VACUUM_WIDGET_DEFAULT_WIDTH,
  normalizeLayoutForStack,
  resolveStackColumns,
} from './widgetGridRules';

/**
 * A favourites grid (a stack section marked "use favourites") shows the
 * devices labelled as favourites in Home Assistant, placing a card for each
 * one that has none there yet. The labels come from the registry service.
 */

const FAVORITE_REGISTRIES: readonly HaRegistryKind[] = ['label', 'entity', 'device'];
const NO_REGISTRIES: readonly HaRegistryKind[] = [];

function sizeOfNewCard(kind: Widget['kind']) {
  const w =
    kind === 'climate'
      ? CLIMATE_WIDGET_WIDTH
      : kind === 'sensor' || kind === 'lock'
        ? 1
        : kind === 'media'
          ? MEDIA_WIDGET_MIN_WIDTH
          : kind === 'vacuum'
            ? VACUUM_WIDGET_DEFAULT_WIDTH
            : kind === 'cover'
              ? COVER_WIDGET_MIN_WIDTH
              : 2;
  const h =
    kind === 'climate'
      ? CLIMATE_WIDGET_HEIGHT
      : kind === 'light'
        ? LIGHT_WIDGET_HEIGHT_OFF
        : kind === 'sensor'
          ? 1
          : kind === 'lock'
            ? LOCK_WIDGET_MIN_HEIGHT
            : kind === 'camera'
              ? CAMERA_WIDGET_MIN_HEIGHT
              : kind === 'vacuum'
                ? VACUUM_WIDGET_DEFAULT_HEIGHT
                : kind === 'cover'
                  ? COVER_WIDGET_MIN_HEIGHT
                  : kind === 'fan'
                    ? 3
                    : kind === 'media'
                      ? MEDIA_WIDGET_MIN_HEIGHT
                      : 1;
  return { w, h };
}

function newFavoriteWidget(
  id: string,
  kind: Widget['kind'],
  entityId: string,
  title: string,
  sectionId: string,
  layout: GridItem,
): Widget {
  return {
    id,
    kind,
    title,
    entityId,
    isFavorite: true,
    placementPolicy: 'favorites-auto',
    status:
      kind === 'media'
        ? 'paused'
        : kind === 'switch'
          ? 'off'
          : kind === 'alarm'
            ? 'disarmed'
            : kind === 'vacuum'
              ? 'docked'
              : kind === 'lock'
                ? 'locked'
                : kind === 'cover'
                  ? 'open'
                  : kind === 'fan'
                    ? 'off'
                    : 'Idle',
    isOn: kind === 'lock' || kind === 'cover',
    value: kind === 'sensor' ? 40 : kind === 'climate' ? 23 : kind === 'vacuum' ? 100 : kind === 'cover' ? 70 : 0,
    unit:
      kind === 'sensor' || kind === 'media' || kind === 'vacuum' || kind === 'cover'
        ? '%'
        : kind === 'climate'
          ? 'C'
          : kind === 'alarm' || kind === 'lock' || kind === 'switch' || kind === 'fan'
            ? ''
            : '%',
    parentSectionId: sectionId,
    layout: { ...layout, i: id },
  };
}

type ProjectionInput = {
  favoriteGridSections: DashboardSection[];
  favoriteEntityIds: ReadonlySet<string>;
  isMarkedFavorite: (widget: Widget) => boolean;
  autoCreateFromHaLabels: boolean;
  states: HaEntityStateMap;
  nextWidgetId: () => number;
};

// Moves marked cards into the favourites grid, then adds one for each
// labelled entity that has none there. Returns the same list when nothing moved.
function projectFavorites(previous: Widget[], input: ProjectionInput): Widget[] {
  const { favoriteGridSections } = input;
  const favoriteSectionById = new Map(favoriteGridSections.map((section) => [section.id, section]));
  const favoriteSectionIds = new Set(favoriteSectionById.keys());
  const fallbackSection = favoriteGridSections[0];
  if (!fallbackSection) return previous;
  let changed = false;
  const occupiedBySection = new Map<string, Array<Pick<GridItem, 'x' | 'y' | 'w' | 'h'>>>();

  const next = previous.map((widget) => {
    const currentParentId = widget.parentSectionId;
    const targetSectionId = resolveFavoriteGridTargetSectionId({
      widget,
      favoriteSectionIds,
      fallbackSectionId: fallbackSection.id,
      isMarkedFavorite: input.isMarkedFavorite(widget),
    });
    const targetSection = targetSectionId ? favoriteSectionById.get(targetSectionId) : undefined;
    if (!targetSectionId || !targetSection) {
      return widget;
    }

    const sectionOccupied = occupiedBySection.get(targetSectionId) ?? [];
    const normalizedSeed = normalizeLayoutForStack(targetSection, {
      i: widget.id,
      x: widget.layout.x,
      y: widget.layout.y,
      w: Math.max(1, Math.round(widget.layout.w)),
      h: Math.max(1, Math.round(widget.layout.h)),
    });
    const hasCollision = sectionOccupied.some((item) => intersects(normalizedSeed, item));

    let resolvedLayout = normalizedSeed;
    if (currentParentId !== targetSectionId || hasCollision) {
      const nextPosition = findFirstFreePosition(
        sectionOccupied,
        resolveStackColumns(targetSection),
        normalizedSeed.w,
        normalizedSeed.h,
      );
      resolvedLayout = normalizeLayoutForStack(targetSection, { ...normalizedSeed, x: nextPosition.x, y: nextPosition.y });
    }

    sectionOccupied.push({ x: resolvedLayout.x, y: resolvedLayout.y, w: resolvedLayout.w, h: resolvedLayout.h });
    occupiedBySection.set(targetSectionId, sectionOccupied);

    if (currentParentId === targetSectionId && sameLayout(widget.layout, resolvedLayout)) {
      return widget;
    }
    changed = true;
    return { ...widget, parentSectionId: targetSectionId, layout: resolvedLayout };
  });

  const nextAfterMoves = changed ? next : previous;
  if (!input.autoCreateFromHaLabels) {
    return nextAfterMoves;
  }

  const targetSection = favoriteSectionById.get(fallbackSection.id) ?? fallbackSection;
  const stackCols = resolveStackColumns(targetSection);
  const sectionOccupied =
    occupiedBySection.get(targetSection.id) ??
    nextAfterMoves
      .filter((widget) => widget.parentSectionId === targetSection.id)
      .map((widget) => ({ x: widget.layout.x, y: widget.layout.y, w: widget.layout.w, h: widget.layout.h }));

  // Entity ids in one fixed order, so every device places favourites alike.
  const sortedFavoriteEntityIds = Array.from(input.favoriteEntityIds).sort((first, second) =>
    first.localeCompare(second, 'en'),
  );
  const additions: Widget[] = [];
  sortedFavoriteEntityIds.forEach((entityId) => {
    // Preferiti is a projection, not a move operation. A manually placed
    // card may remain on the root canvas while an automatically managed
    // card for the same HA entity is shown in the favorites grid.
    if (hasFavoriteGridProjection([...nextAfterMoves, ...additions], entityId, favoriteSectionIds)) {
      return;
    }
    const kind = resolveWidgetKindFromEntityId(entityId);
    if (!kind) {
      return;
    }
    const friendlyName = input.states[entityId]?.rawAttributes?.friendly_name;
    const title =
      (typeof friendlyName === 'string' ? friendlyName.trim() : '') || fallbackTitleFromEntityId(entityId) || entityId;
    const size = sizeOfNewCard(kind);
    const normalizedSeed = normalizeLayoutForStack(targetSection, { i: entityId, x: 0, y: 0, w: size.w, h: size.h });
    const nextPosition = findFirstFreePosition(sectionOccupied, stackCols, normalizedSeed.w, normalizedSeed.h);
    const layout = normalizeLayoutForStack(targetSection, { ...normalizedSeed, x: nextPosition.x, y: nextPosition.y });
    additions.push(newFavoriteWidget(`${kind}.custom_${input.nextWidgetId()}`, kind, entityId, title, targetSection.id, layout));
    sectionOccupied.push({ x: layout.x, y: layout.y, w: layout.w, h: layout.h });
  });

  return additions.length === 0 ? nextAfterMoves : [...nextAfterMoves, ...additions];
}

export function useFavoriteGridProjection({
  store,
  isHaConnected,
  sections,
  setWidgets,
  nextWidgetIdRef,
}: {
  store: HaEntityStore;
  isHaConnected: boolean;
  sections: DashboardSection[];
  setWidgets: Dispatch<SetStateAction<Widget[]>>;
  nextWidgetIdRef: MutableRefObject<number>;
}) {
  const favoriteGridSections = useMemo(
    () => sections.filter((section) => section.kind === 'stack-grid' && (section.stackUseFavoritesGrid ?? false)),
    [sections],
  );
  const hasFavoriteGrid = favoriteGridSections.length > 0;
  const registries = useHaRegistries(hasFavoriteGrid ? FAVORITE_REGISTRIES : NO_REGISTRIES);

  // The entities labelled as favourites, themselves or through their device.
  // Kept from the last complete answer while a registry is missing.
  const lastFavoritesRef = useRef<{ detected: boolean; entityIds: string[] }>({ detected: false, entityIds: [] });
  const favorites = useMemo(() => {
    if (!isHaConnected || !hasFavoriteGrid) {
      return { detected: false, entityIds: [] as string[] };
    }
    const labelsPayload = registries.registries.label.payload;
    const entitiesPayload = registries.registries.entity.payload;
    const devicesPayload = registries.registries.device.payload;
    if (!labelsPayload || !entitiesPayload) {
      return lastFavoritesRef.current;
    }
    const favoriteLabelIds = parseFavoriteLabelIds(labelsPayload);
    const favoriteEntityIds = parseEntityIdsByLabelIds(entitiesPayload, favoriteLabelIds);
    const favoriteDeviceIds = parseDeviceIdsByLabelIds(devicesPayload, favoriteLabelIds);
    parseEntityIdsByDeviceIds(entitiesPayload, favoriteDeviceIds).forEach((entityId) => favoriteEntityIds.add(entityId));
    // Entity ids in one fixed order, the same on every device.
    const entityIds = Array.from(favoriteEntityIds).sort((first, second) => first.localeCompare(second, 'en'));
    const last = lastFavoritesRef.current;
    const same =
      last.detected === favoriteLabelIds.size > 0 &&
      last.entityIds.length === entityIds.length &&
      last.entityIds.every((entityId, index) => entityId === entityIds[index]);
    return same ? last : { detected: favoriteLabelIds.size > 0, entityIds };
  }, [hasFavoriteGrid, isHaConnected, registries.registries]);
  useEffect(() => {
    lastFavoritesRef.current = favorites;
  }, [favorites]);

  const favoriteEntityIdLookup = useMemo(() => new Set(favorites.entityIds), [favorites.entityIds]);

  const project = useCallback(() => {
    if (!hasFavoriteGrid) return;
    const autoCreateFromHaLabels = isHaConnected && favorites.detected && favoriteEntityIdLookup.size > 0;
    const isMarkedFavorite = (widget: Widget) =>
      isHaConnected && favorites.detected ? favoriteEntityIdLookup.has(widget.entityId) : widget.isFavorite !== false;
    setWidgets((previous) =>
      projectFavorites(previous, {
        favoriteGridSections,
        favoriteEntityIds: favoriteEntityIdLookup,
        isMarkedFavorite,
        autoCreateFromHaLabels,
        states: store.getSnapshot(),
        nextWidgetId: () => nextWidgetIdRef.current++,
      }),
    );
  }, [favoriteEntityIdLookup, favoriteGridSections, favorites.detected, hasFavoriteGrid, isHaConnected, nextWidgetIdRef, setWidgets, store]);

  useEffect(() => {
    project();
  }, [project]);

  // A favourite whose state arrives later gets its card then, with its name.
  useEffect(() => {
    if (!hasFavoriteGrid) return undefined;
    return store.subscribe(project);
  }, [hasFavoriteGrid, project, store]);

  return { favoriteEntityIdLookup, favoriteLabelDetected: favorites.detected };
}
