// The room shown, as the page draws it: its entities by kind, the panels under
// its header, what the header says about it, its light lockouts, its camera
// viewer, its tiles and its sections.
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HiddenRoomEntitiesByRoom, RoomsCallApi, RoomsDashboardProps } from './roomsTypes';
import { useRoomSections } from './sections/useRoomSections';
import { useRoomTiles, type RoomTileCallbacks } from './sections/useRoomTiles';
import { useRoomCameraViewer } from './useRoomCameraViewer';
import type { RoomCatalog } from './useRoomCatalog';
import { useRoomEntities } from './useRoomEntities';
import { useRoomLightLockouts } from './useRoomLightLockouts';
import { useRoomPanels } from './useRoomPanels';
import type { RoomRegistriesView } from './useRoomRegistries';
import type { RoomSelection } from './useRoomSelection';
import { useRoomSummary } from './useRoomSummary';

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

export function useRoomView({
  haConnected,
  isLoading,
  isEditMode,
  canManageRooms,
  onCallApi,
  haStates,
  cameraPtzEntityIds,
  tileCallbacks,
  hiddenRoomEntitiesByRoom,
  registry,
  catalog,
  selection,
  formatNumber,
  rt,
}: {
  haConnected: boolean;
  isLoading: boolean;
  isEditMode: boolean;
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  haStates: RoomsDashboardProps['haStates'];
  cameraPtzEntityIds: string[];
  tileCallbacks: RoomTileCallbacks;
  hiddenRoomEntitiesByRoom: HiddenRoomEntitiesByRoom;
  registry: RoomRegistriesView;
  catalog: RoomCatalog;
  selection: RoomSelection;
  formatNumber: FormatNumber;
  rt: RoomsTranslator;
}) {
  const { activeRoomTab, activeRoomArea } = selection;
  const { roomRegistryByEntityId } = registry;
  const entities = useRoomEntities({ activeRoomTab, haStates, hiddenRoomEntitiesByRoom, registries: registry });
  const { visibleActiveBuckets } = entities;
  const panels = useRoomPanels({ visibleActiveBuckets, roomRegistryByEntityId, haStates, activeRoomArea });
  const summary = useRoomSummary({
    visibleActiveBuckets,
    haStates,
    roomAmbientSensors: panels.roomAmbientSensors,
    roomPanelEntityIds: panels.roomPanelEntityIds,
    activeRoomArea,
    formatNumber,
    rt,
  });
  const lockouts = useRoomLightLockouts({
    haConnected,
    canManageRooms,
    onCallApi,
    effectiveHaAreas: catalog.effectiveHaAreas,
    haStates,
    lightEntityIds: visibleActiveBuckets.lights,
    activeRoomAreaId: selection.activeRoomAreaId,
    rt,
  });
  const camera = useRoomCameraViewer({ cameraEntityIds: visibleActiveBuckets.cameras, haStates, cameraPtzEntityIds });
  const { buildRoomTiles, ...tileControls } = useRoomTiles({
    haConnected,
    isLoading,
    haStates,
    resolveLightLockoutLabel: lockouts.resolveLightLockoutLabel,
    onOpenCamera: camera.setActiveEntityId,
    ...tileCallbacks,
  });
  const sections = useRoomSections({
    activeRoomId: selection.activeRoomId,
    entities,
    mediaEntityIds: summary.mediaEntityIds,
    roomPanelEntityIds: panels.roomPanelEntityIds,
    roomPanelEntityIdSet: panels.roomPanelEntityIdSet,
    roomRegistryByEntityId,
    buildRoomTiles,
    haStates,
    isEditMode,
    rt,
  });
  return { entities, panels, summary, lockouts, camera, tileControls, sections };
}

export type RoomViewModel = ReturnType<typeof useRoomView>;
