// The room's camera viewer: which camera it shows, if any, and every camera of
// the room as the viewer lists them. A camera tile opens it instead of a
// device detail.
import React from 'react';
import { buildRoomTileWidget } from '../../compact/rooms/roomTileModel';
import { buildCameraCardModel } from '../../components/widgets/cameraCardModel';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../types/ha';
import { getEntityFriendlyName } from './entityLabelModel';

export function useRoomCameraViewer({
  cameraEntityIds,
  haStates,
  cameraPtzEntityIds,
}: {
  // The cameras the room shows, one entity per camera.
  cameraEntityIds: string[];
  haStates: HaEntityStateMap;
  cameraPtzEntityIds: string[];
}) {
  const { t } = useI18n();
  const [activeCameraViewerEntityId, setActiveCameraViewerEntityId] = React.useState<string | null>(null);

  const roomCameraViewerItems = React.useMemo(
    () => cameraEntityIds.map((entityId) => {
      const liveEntity = haStates[entityId];
      const widget = buildRoomTileWidget(entityId, 'camera', getEntityFriendlyName(entityId, liveEntity));
      const model = buildCameraCardModel(widget, liveEntity, t);
      return {
        entityId,
        name: model.title,
        statusLabel: model.statusLabel,
        subtitle: model.subtitle,
        streamUrl: model.streamUrl,
        snapshotUrl: model.imageUrl,
        isOffline: !model.isAvailable,
        supportsPtz: cameraPtzEntityIds.includes(entityId),
      };
    }),
    [cameraEntityIds, cameraPtzEntityIds, haStates, t],
  );

  return {
    activeEntityId: activeCameraViewerEntityId,
    setActiveEntityId: setActiveCameraViewerEntityId,
    items: roomCameraViewerItems,
  };
}
