// One Home Assistant instance can manage two homes at once, and the floor
// registry is the only place that shows it. This scopes the room browser to
// one property at a time; with a single property nothing changes.
import React from 'react';
import { useRoomProperties } from '../../hooks/useRoomProperties';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { RoomProperty } from '../../services/roomProperties';
import type { RoomCatalog } from './useRoomCatalog';
import type { RoomsCallApi } from './roomsTypes';

export function useRoomPropertyScope({
  catalog,
  haConnected,
  canManageRooms,
  onCallApi,
  rt,
}: {
  catalog: RoomCatalog;
  haConnected: boolean;
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  rt: RoomsTranslator;
}) {
  const { effectiveHaAreas, effectiveHaFloors } = catalog;
  const {
    properties: roomProperties,
    selectedProperty,
    selectProperty,
    hasMultipleProperties,
    isGroupingCustomised,
    overrides: propertyOverrides,
    saveState: propertySaveState,
    assignFloorToProperty,
    moveFloorToNewProperty,
    renameProperty,
    resetGrouping: resetPropertyGrouping,
  } = useRoomProperties({
    floors: effectiveHaFloors,
    areas: effectiveHaAreas,
    haConnected,
    canManage: canManageRooms,
    callApi: onCallApi,
  });

  const propertyLabel = React.useCallback(
    (property: RoomProperty | null | undefined) => property?.name?.trim() || rt('propertyUnnamed'),
    [rt],
  );

  const propertyFloorIds = React.useMemo(
    () =>
      new Set(
        hasMultipleProperties && selectedProperty
          ? selectedProperty.floorIds
          : effectiveHaFloors.map((floor) => floor.floor_id),
      ),
    [effectiveHaFloors, hasMultipleProperties, selectedProperty],
  );

  const propertyFloors = React.useMemo(
    () => effectiveHaFloors.filter((floor) => propertyFloorIds.has(floor.floor_id)),
    [effectiveHaFloors, propertyFloorIds],
  );

  return {
    roomProperties,
    selectedProperty,
    selectProperty,
    hasMultipleProperties,
    isGroupingCustomised,
    propertyOverrides,
    propertySaveState,
    assignFloorToProperty,
    moveFloorToNewProperty,
    renameProperty,
    resetPropertyGrouping,
    propertyLabel,
    propertyFloorIds,
    propertyFloors,
  };
}

export type RoomPropertyScope = ReturnType<typeof useRoomPropertyScope>;
