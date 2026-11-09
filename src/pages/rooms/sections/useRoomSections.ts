// The sections of the room shown, built from its entities, with the ones the
// user opened to show every tile, and which sections take room on the page.
import React from 'react';
import type { HomeTile } from '../../../compact/home/homeViewModel';
import type { RoomRegistryEntity } from '../../../compact/rooms/roomTileModel';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../../types/ha';
import { buildRoomSectionViews, buildRoomSensorSection, createSectionVisibility } from '../roomSectionsModel';
import type { RoomEntities } from '../useRoomEntities';

export function useRoomSections({
  activeRoomId,
  entities,
  mediaEntityIds,
  roomPanelEntityIds,
  roomPanelEntityIdSet,
  roomRegistryByEntityId,
  buildRoomTiles,
  haStates,
  isEditMode,
  rt,
}: {
  activeRoomId: string;
  entities: RoomEntities;
  mediaEntityIds: string[];
  // The room's devices drawn as panels above the sections.
  roomPanelEntityIds: string[];
  roomPanelEntityIdSet: Set<string>;
  roomRegistryByEntityId: Map<string, RoomRegistryEntity>;
  buildRoomTiles: (entityIds: readonly string[]) => HomeTile[];
  haStates: HaEntityStateMap;
  isEditMode: boolean;
  rt: RoomsTranslator;
}) {
  const {
    activeBuckets,
    visibleActiveBuckets,
    roomEntityIds,
    hiddenActiveRoomEntityIds,
    unavailableActiveRoomEntityIds,
  } = entities;
  // Sections showing every tile rather than the first few.
  const [expandedSectionIds, setExpandedSectionIds] = React.useState<Record<string, boolean>>({});

  // Another room opens with every section folded again.
  React.useEffect(() => {
    setExpandedSectionIds({});
  }, [activeRoomId]);

  const toggleSectionExpanded = (sectionId: string) =>
    setExpandedSectionIds((current) => ({ ...current, [sectionId]: !current[sectionId] }));

  const roomSections = React.useMemo(
    () =>
      buildRoomSectionViews({
        rt,
        buckets: activeBuckets,
        visibleBuckets: visibleActiveBuckets,
        roomEntityIds,
        mediaEntityIds,
        panelEntityIdSet: roomPanelEntityIdSet,
        registryByEntityId: roomRegistryByEntityId,
        heldBack: { unavailableIds: unavailableActiveRoomEntityIds, hiddenIds: hiddenActiveRoomEntityIds },
        buildTiles: buildRoomTiles,
      }),
    [
      activeBuckets,
      buildRoomTiles,
      hiddenActiveRoomEntityIds,
      mediaEntityIds,
      roomEntityIds,
      roomPanelEntityIdSet,
      roomRegistryByEntityId,
      rt,
      unavailableActiveRoomEntityIds,
      visibleActiveBuckets,
    ],
  );

  const sensorSection = React.useMemo(
    () =>
      buildRoomSensorSection({
        rt,
        buckets: activeBuckets,
        visibleSensorIds: visibleActiveBuckets.sensors,
        haStates,
        heldBack: { unavailableIds: unavailableActiveRoomEntityIds, hiddenIds: hiddenActiveRoomEntityIds },
      }),
    [activeBuckets, haStates, hiddenActiveRoomEntityIds, rt, unavailableActiveRoomEntityIds, visibleActiveBuckets.sensors],
  );

  const { hasSectionContent, isSectionWorthShowing } = createSectionVisibility({
    roomSections,
    sensorItemCount: sensorSection.items.length,
    hasComfortPanels: roomPanelEntityIds.length > 0,
    isEditMode,
  });

  return {
    roomSections,
    sensorSection,
    expandedSectionIds,
    toggleSectionExpanded,
    hasSectionContent,
    isSectionWorthShowing,
  };
}

export type RoomSections = ReturnType<typeof useRoomSections>;
