// The Rooms page: one room of the house at a time, with its readings and
// appliances, its devices by kind, and the sheets that manage rooms, floors,
// properties and what each section holds. This file wires the hooks under
// ./rooms/ together and lays out their components; the logic lives there.
import CameraViewer from '../components/camera/CameraViewer';
import { useI18n } from '../i18n/I18nProvider';
import { useRoomsTranslations } from '../i18n/roomsTranslations';
import { LightLockoutEditor } from './rooms/editor/LightLockoutEditor';
import { SectionEditorSheet } from './rooms/editor/SectionEditorSheet';
import { useSectionEditor } from './rooms/editor/useSectionEditor';
import { useSectionEditorState } from './rooms/editor/useSectionEditorState';
import { FloorDeleteDialog } from './rooms/floors/FloorDeleteDialog';
import { FloorSheet } from './rooms/floors/FloorSheet';
import { useFloorManager } from './rooms/floors/useFloorManager';
import { RoomDeleteDialog } from './rooms/manage/RoomDeleteDialog';
import { RoomManagerSheet } from './rooms/manage/RoomManagerSheet';
import { useRoomManager } from './rooms/manage/useRoomManager';
import { PropertySheet } from './rooms/properties/PropertySheet';
import { usePropertySheet } from './rooms/properties/usePropertySheet';
import { RoomsEmptyState } from './rooms/RoomsEmptyState';
import { RoomsLoadingState } from './rooms/RoomsLoadingState';
import { RoomView } from './rooms/RoomView';
import type { RoomsDashboardProps } from './rooms/roomsTypes';
import { useGridEngineBreakpoint } from './rooms/useGridEngineBreakpoint';
import { useHiddenRoomEntities } from './rooms/useHiddenRoomEntities';
import { useRoomNavigation } from './rooms/useRoomNavigation';
import { useRoomTitleScroller } from './rooms/useRoomTitleScroller';
import { useRoomView } from './rooms/useRoomView';
import '../compact/rooms/rooms.css';

export type {
  CustomRoomRecord,
  RoomEntityBuckets,
  RoomsRegistries,
  RoomsRegistryState,
  RoomTab,
} from './rooms/roomsTypes';

export function RoomsDashboard({
  onOpenEntity,
  onToggleTile,
  onClimateStep,
  onLockTile,
  isEditMode = false,
  isLoading = false,
  haConnected,
  canManageRooms = false,
  haAreas,
  haStates,
  onCallApi,
  onCallService,
  cameraPtzEntityIds = [],
  onCameraPtzMove,
  onCameraPtzStop,
  requestedRoomId = null,
  sharedHiddenEntitiesByRoom = undefined,
  onPublishHiddenEntitiesByRoom = undefined,
  registries = undefined,
  onRefreshRegistries = undefined,
}: RoomsDashboardProps) {
  const rt = useRoomsTranslations();
  const { formatNumber } = useI18n();

  const { registry, catalog, scope, selection } = useRoomNavigation({
    haConnected, haAreas, registries, canManageRooms, onCallApi, requestedRoomId, rt,
  });
  const { activeRoomTab } = selection;
  // The editor's state comes first: a hidden device the house did not accept
  // says so on the editor's error line.
  const editorState = useSectionEditorState({
    canManageRooms, haConnected, onCallApi, activeRoomId: selection.activeRoomId, activeRoomTab,
  });
  const { hiddenRoomEntitiesByRoom, setHiddenRoomEntitiesByRoom } = useHiddenRoomEntities({
    sharedHiddenEntitiesByRoom,
    canManageRooms,
    onPublishHiddenEntitiesByRoom,
    onPublishFailed: () => editorState.setSectionActionError(rt('hiddenDevicesSaveFailed')),
  });
  const manager = useRoomManager({ canManageRooms, haConnected, onCallApi, haStates, catalog, selection, rt });
  const floors = useFloorManager({
    canManageRooms, onCallApi, catalog, scope, selection, setHaFloors: registry.setHaFloors, rt,
  });
  const propertySheet = usePropertySheet();
  const view = useRoomView({
    haConnected, isLoading, isEditMode, canManageRooms, onCallApi, haStates, cameraPtzEntityIds,
    tileCallbacks: { onOpenEntity, onToggleTile, onClimateStep, onLockTile, onCallService },
    hiddenRoomEntitiesByRoom, registry, catalog, selection, formatNumber, rt,
  });
  const sectionEditor = useSectionEditor({
    editor: editorState, canManageRooms, onCallApi, onRefreshRegistries, registry, haStates, activeRoomTab,
    areaById: catalog.areaById, hiddenActiveRoomEntityIds: view.entities.hiddenActiveRoomEntityIds,
    setHiddenRoomEntitiesByRoom, rt,
  });
  const breakpoint = useGridEngineBreakpoint();
  const titleScroller = useRoomTitleScroller({
    activeRoomTitleKey: selection.activeRoomTitleKey,
    roomTabCount: selection.roomTabs.length,
  });

  const isRoomsInitialLoading =
    isLoading ||
    (haConnected && Boolean(onCallApi) && (!registry.hasLoadedRegistryMetadata || !registry.hasLoadedFloorMetadata));
  if (isRoomsInitialLoading) {
    return <RoomsLoadingState />;
  }
  if (selection.roomTabs.length === 0) {
    return <RoomsEmptyState />;
  }

  const openProperties = () => propertySheet.setIsOpen(true);

  return (
    <div className="rooms-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide min-w-0 max-w-full">
        <RoomView
          view={view}
          breakpoint={breakpoint}
          selection={selection}
          scope={scope}
          titleScroller={titleScroller}
          editor={editorState}
          haStates={haStates}
          haConnected={haConnected}
          isEditMode={isEditMode}
          onOpenEntity={onOpenEntity}
          onOpenFloors={() => floors.setIsFloorLayerOpen(true)}
          onManageProperties={canManageRooms ? openProperties : undefined}
        />
      </div>
      <SectionEditorSheet
        canManageRooms={canManageRooms}
        controller={sectionEditor}
        roomTitle={selection.activeRoomTitle}
        catalog={catalog}
        activeRoomId={activeRoomTab?.id}
        lockoutEditor={
          <LightLockoutEditor
            sectionId={editorState.editingRoomSection?.id}
            isSelectionMode={editorState.isSectionTargetSelectionMode}
            activeRoomAreaId={selection.activeRoomAreaId}
            buckets={view.entities.activeBuckets}
            lockouts={view.lockouts}
            haStates={haStates}
          />
        }
      />
      <PropertySheet scope={scope} sheet={propertySheet} canManageRooms={canManageRooms} floorById={catalog.floorById} />
      <FloorSheet
        floors={floors}
        catalog={catalog}
        scope={scope}
        selectedFloorId={selection.selectedFloorId}
        canManageRooms={canManageRooms}
        onOpenManager={() => manager.setIsManageOpen(true)}
      />
      <RoomManagerSheet
        manager={manager}
        catalog={catalog}
        canManageRooms={canManageRooms}
        isLoadingAreaMetadata={registry.isLoadingAreaMetadata}
        canDeleteHaAreas={Boolean(onCallApi)}
        onOpenProperties={openProperties}
      />
      <RoomDeleteDialog manager={manager} />
      <FloorDeleteDialog floors={floors} />

      <CameraViewer
        isOpen={Boolean(view.camera.activeEntityId)}
        cameras={view.camera.items}
        activeEntityId={view.camera.activeEntityId}
        onActiveEntityChange={view.camera.setActiveEntityId}
        onClose={() => view.camera.setActiveEntityId(null)}
        commandsEnabled={haConnected && !isEditMode}
        onPtzMove={onCameraPtzMove}
        onPtzStop={onCameraPtzStop}
      />
    </div>
  );
}

export default RoomsDashboard;
