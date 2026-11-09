// The devices hidden in each room. Hidden devices belong to the house, so
// every device of the household hides the same ones. The browser copy is the
// offline fallback and is published once when Home Assistant has none yet.
import { useSharedPresentationSetting } from '../../hooks/useSharedPresentationSetting';
import {
  ROOMS_HIDDEN_ENTITIES_ADOPTION_MARKER_KEY,
  applyHiddenEntitiesByRoomPatch,
  diffHiddenEntitiesByRoom,
  isHiddenEntitiesByRoomEmpty,
  isSameHiddenEntitiesByRoom,
  toSharedSettingPublishResult,
} from '../../services/sharedPresentationSettings';
import { readStoredHiddenRoomEntitiesByRoom, writeStoredHiddenRoomEntitiesByRoom } from './roomsStorage';
import type { HiddenRoomEntitiesByRoom, RoomsDashboardProps } from './roomsTypes';

export function useHiddenRoomEntities({
  sharedHiddenEntitiesByRoom,
  canManageRooms,
  onPublishHiddenEntitiesByRoom,
  onPublishFailed,
}: {
  sharedHiddenEntitiesByRoom: RoomsDashboardProps['sharedHiddenEntitiesByRoom'];
  canManageRooms: boolean;
  onPublishHiddenEntitiesByRoom: RoomsDashboardProps['onPublishHiddenEntitiesByRoom'];
  // Called when the house did not accept a change; the edit is already undone.
  onPublishFailed: () => void;
}) {
  const hiddenRoomEntitiesSetting = useSharedPresentationSetting<HiddenRoomEntitiesByRoom>({
    shared: sharedHiddenEntitiesByRoom,
    canPublish: canManageRooms,
    publish: onPublishHiddenEntitiesByRoom
      ? async (next, base) => toSharedSettingPublishResult(
        await onPublishHiddenEntitiesByRoom((current) =>
          applyHiddenEntitiesByRoomPatch(current, diffHiddenEntitiesByRoom(base, next))),
      )
      : undefined,
    readBrowser: readStoredHiddenRoomEntitiesByRoom,
    writeBrowser: writeStoredHiddenRoomEntitiesByRoom,
    isEmpty: isHiddenEntitiesByRoomEmpty,
    isEqual: isSameHiddenEntitiesByRoom,
    adoptionMarkerKey: ROOMS_HIDDEN_ENTITIES_ADOPTION_MARKER_KEY,
    onPublishFailed: () => onPublishFailed(),
  });

  return {
    hiddenRoomEntitiesByRoom: hiddenRoomEntitiesSetting.value,
    setHiddenRoomEntitiesByRoom: hiddenRoomEntitiesSetting.update,
  };
}
