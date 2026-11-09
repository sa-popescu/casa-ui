// The sections of a room as the page draws them: what each one shows, what
// its editor lists and what it holds back, the line its header carries, and
// which sections take room on the page at all.
import type { RoomSensorStripItem } from '../../components/rooms/RoomSensorStrip';
import type { HomeTile } from '../../compact/home/homeViewModel';
import { selectRoomOtherEntityIds, type RoomRegistryEntity } from '../../compact/rooms/roomTileModel';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import { disambiguateEntityLabels, resolveEntityReading } from '../../services/roomReadings';
import type { HaEntityStateMap } from '../../types/ha';
import { getEntityFriendlyName } from './entityLabelModel';
import { getRoomSectionEntityIds } from './roomBucketsModel';
import type { RoomEntityBuckets } from './roomsTypes';
import { uniqueStrings } from './roomTextModel';

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

// A room section as the page draws it: its tiles, what its editor lists, and
// what it holds back.
export type RoomSectionView = {
  id: string;
  label: string;
  tiles: HomeTile[];
  editEntityIds: string[];
  unavailableCount: number;
  hiddenCount: number;
  emptyTitle: string;
  emptyDescription: string;
};

// The sensors section draws rows rather than tiles.
export type RoomSensorSectionView = Omit<RoomSectionView, 'tiles'> & { items: RoomSensorStripItem[] };

// What every section needs to say about itself when it has nothing to show.
export type RoomSectionSummary = Pick<
  RoomSectionView,
  'id' | 'label' | 'editEntityIds' | 'unavailableCount' | 'hiddenCount' | 'emptyTitle' | 'emptyDescription'
>;

type HeldBack = { unavailableIds: Set<string>; hiddenIds: Set<string> };

// How many of a section's entities are unavailable, and how many the owner hid.
function countHeldBack(entityIds: string[], { unavailableIds, hiddenIds }: HeldBack) {
  return {
    unavailableCount: entityIds.filter(
      (entityId) => unavailableIds.has(entityId) && !hiddenIds.has(entityId),
    ).length,
    hiddenCount: entityIds.filter(
      (entityId) => hiddenIds.has(entityId) && !unavailableIds.has(entityId),
    ).length,
  };
}

export function buildRoomSectionViews({
  rt,
  buckets,
  visibleBuckets,
  roomEntityIds,
  mediaEntityIds,
  panelEntityIdSet,
  registryByEntityId,
  heldBack,
  buildTiles,
}: {
  rt: RoomsTranslator;
  // Every entity of the room, and the ones it shows.
  buckets: RoomEntityBuckets;
  visibleBuckets: RoomEntityBuckets;
  roomEntityIds: string[];
  mediaEntityIds: string[];
  panelEntityIdSet: Set<string>;
  registryByEntityId: Map<string, RoomRegistryEntity>;
  heldBack: HeldBack;
  buildTiles: (entityIds: readonly string[]) => HomeTile[];
}) {
  const isShown = (entityId: string) =>
    !heldBack.hiddenIds.has(entityId) && !heldBack.unavailableIds.has(entityId);
  const otherEntityIds = selectRoomOtherEntityIds(
    getRoomSectionEntityIds('accessories', buckets),
    roomEntityIds,
    registryByEntityId,
  );
  const definitions: Array<Omit<RoomSectionView, 'tiles' | 'unavailableCount' | 'hiddenCount'> & { shown: string[] }> = [
    {
      id: 'clima',
      label: rt('climate'),
      // The ones drawn as panels above are not repeated as tiles.
      shown: [...visibleBuckets.climates, ...visibleBuckets.fans].filter(
        (entityId) => !panelEntityIdSet.has(entityId),
      ),
      editEntityIds: getRoomSectionEntityIds('clima', buckets),
      emptyTitle: rt('noClimate'),
      emptyDescription: rt('climateEmptyDescription'),
    },
    {
      id: 'lights',
      label: rt('lights'),
      shown: visibleBuckets.lights,
      editEntityIds: getRoomSectionEntityIds('lights', buckets),
      emptyTitle: rt('noLights'),
      emptyDescription: rt('lightsEmptyDescription'),
    },
    {
      id: 'switches',
      label: rt('switches'),
      shown: visibleBuckets.switches,
      editEntityIds: getRoomSectionEntityIds('switches', buckets),
      emptyTitle: rt('noSwitches'),
      emptyDescription: rt('switchesEmptyDescription'),
    },
    {
      id: 'security',
      label: rt('security'),
      shown: [...visibleBuckets.locks, ...visibleBuckets.cameras],
      editEntityIds: getRoomSectionEntityIds('security', buckets),
      emptyTitle: rt('noSecurity'),
      emptyDescription: rt('securityEmptyDescription'),
    },
    {
      id: 'media',
      label: rt('domainMedia'),
      shown: mediaEntityIds,
      editEntityIds: getRoomSectionEntityIds('media', buckets),
      emptyTitle: rt('noMedia'),
      emptyDescription: rt('mediaEmptyDescription'),
    },
    {
      id: 'accessories',
      label: rt('otherDevices'),
      shown: otherEntityIds.filter(isShown).filter((entityId) => !panelEntityIdSet.has(entityId)),
      editEntityIds: otherEntityIds,
      emptyTitle: rt('noOtherDevices'),
      emptyDescription: rt('otherDevicesDescription'),
    },
  ];
  return new Map<string, RoomSectionView>(
    definitions.map(({ shown, ...definition }) => [
      definition.id,
      {
        ...definition,
        editEntityIds: uniqueStrings(definition.editEntityIds),
        tiles: buildTiles(shown),
        ...countHeldBack(definition.editEntityIds, heldBack),
      },
    ]),
  );
}

/**
 * Sensors are read-only numbers, so they get rows rather than tiles, and a
 * row opens the sensor's detail the way a tile's body does.
 */
export function buildRoomSensorSection({
  rt,
  buckets,
  visibleSensorIds,
  haStates,
  heldBack,
}: {
  rt: RoomsTranslator;
  buckets: RoomEntityBuckets;
  // The sensors the room shows.
  visibleSensorIds: string[];
  haStates: HaEntityStateMap;
  heldBack: HeldBack;
}): RoomSensorSectionView {
  const allEntityIds = getRoomSectionEntityIds('sensors', buckets);
  const items = disambiguateEntityLabels(
    visibleSensorIds.map((entityId) => ({
      entityId,
      name: getEntityFriendlyName(entityId, haStates[entityId]),
    })),
  ).map<RoomSensorStripItem>((entry) => ({
    entityId: entry.entityId,
    label: entry.label,
    fullName: entry.fullName,
    reading: resolveEntityReading(entry.entityId, haStates[entry.entityId]),
  }));
  return {
    id: 'sensors',
    label: rt('sensors'),
    items,
    editEntityIds: uniqueStrings(allEntityIds),
    ...countHeldBack(allEntityIds, heldBack),
    emptyTitle: rt('noSensors'),
    emptyDescription: rt('sensorsEmptyDescription'),
  };
}

// How many tiles or rows the section holds, as Home counts its groups: a
// bare number, since one device can bring several entities.
export function formatSectionMeta(
  rt: RoomsTranslator,
  formatNumber: FormatNumber,
  count: number,
  unavailableCount: number,
  shown?: number,
) {
  return (
    [
      count > 0
        ? shown !== undefined && shown < count
          ? rt('shownOfTotal', { shown, total: count })
          : formatNumber(count)
        : null,
      unavailableCount > 0
        ? rt(unavailableCount === 1 ? 'unavailableHiddenOne' : 'unavailableHiddenMany', { count: unavailableCount })
        : null,
    ]
      .filter(Boolean)
      .join(' · ') || undefined
  );
}

export function createSectionVisibility({
  roomSections,
  sensorItemCount,
  hasComfortPanels,
  isEditMode,
}: {
  roomSections: Map<string, RoomSectionView>;
  sensorItemCount: number;
  // Comfort devices of the room are drawn as panels above the sections.
  hasComfortPanels: boolean;
  isEditMode: boolean;
}) {
  const hasSectionContent = (sectionId: string) =>
    sectionId === 'sensors'
      ? sensorItemCount > 0
      : (roomSections.get(sectionId)?.tiles.length ?? 0) > 0;

  // The catch-all section only takes room when it shows something, or when the
  // owner hid something in it and may want it back.
  const isSectionWorthShowing = (sectionId: string) => {
    // Comfort devices drawn as panels above leave no empty section behind.
    if (sectionId === 'clima' && hasComfortPanels && !hasSectionContent('clima')) return false;
    if (hasSectionContent(sectionId)) return true;
    // An empty section, with its "add devices", is for setting the room up:
    // it shows while the page is edited, or when it hides something.
    if (isEditMode) return sectionId !== 'accessories' || (roomSections.get('accessories')?.hiddenCount ?? 0) > 0;
    const section = roomSections.get(sectionId);
    return (section?.hiddenCount ?? 0) > 0 || (section?.unavailableCount ?? 0) > 0;
  };

  return { hasSectionContent, isSectionWorthShowing };
}
