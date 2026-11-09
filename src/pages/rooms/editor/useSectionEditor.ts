// The section editor of the room shown, put together from its state (made
// earlier by the page, see useSectionEditorState), the rows it lists and what
// it changes.
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { HiddenRoomEntitiesByRoom, RoomsCallApi, RoomsDashboardProps, RoomTab } from '../roomsTypes';
import type { RoomRegistriesView } from '../useRoomRegistries';
import type { SectionEditorController } from './sectionEditorController';
import { useSectionDeviceActions } from './useSectionDeviceActions';
import type { SectionEditorState } from './useSectionEditorState';
import { useSectionEditorTargets } from './useSectionEditorTargets';

export function useSectionEditor({
  editor,
  canManageRooms,
  onCallApi,
  onRefreshRegistries,
  registry,
  haStates,
  activeRoomTab,
  areaById,
  hiddenActiveRoomEntityIds,
  setHiddenRoomEntitiesByRoom,
  rt,
}: {
  editor: SectionEditorState;
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  onRefreshRegistries: RoomsDashboardProps['onRefreshRegistries'];
  registry: RoomRegistriesView;
  haStates: HaEntityStateMap;
  activeRoomTab: RoomTab | null;
  areaById: Map<string, HaArea>;
  hiddenActiveRoomEntityIds: Set<string>;
  setHiddenRoomEntitiesByRoom: (update: (current: HiddenRoomEntitiesByRoom) => HiddenRoomEntitiesByRoom) => void;
  rt: RoomsTranslator;
}): SectionEditorController {
  const targets = useSectionEditorTargets({
    editor,
    registries: registry,
    haStates,
    hiddenActiveRoomEntityIds,
    activeRoomTab,
    areaById,
    rt,
  });
  const actions = useSectionDeviceActions({
    canManageRooms,
    onCallApi,
    onRefreshRegistries,
    activeRoomTab,
    hiddenActiveRoomEntityIds,
    setHiddenRoomEntitiesByRoom,
    registries: registry,
    editor,
    targets,
    rt,
  });
  return { editor, targets, actions };
}
