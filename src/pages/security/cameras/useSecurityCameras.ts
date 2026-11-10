/**
 * The cameras of the Security page: the ones Home Assistant has, the ones the
 * house chose to show (the reachable ones first), what each preview card and
 * the viewer need, and which camera the viewer has open.
 */
import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { isEntityUnavailable } from '../../../services/entityAvailability';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import { pickOneEntityPerDevice, sortReachableFirst } from '../../../services/roomEntityPolicy';
import type { HaEntityStateMap } from '../../../types/ha';
import { buildSecurityCameraEntry } from './securityCameraEntry';
import { resolveCameraFriendlyName } from './securityCameraModel';

export function useSecurityCameras({
  cameraEntityOptions,
  cameraPtzEntityIds,
  haEntityRegistry,
  haStates,
  visibleCameraEntityIds,
}: {
  cameraEntityOptions: string[];
  cameraPtzEntityIds: string[];
  haEntityRegistry: HaEntityRegistryEntry[];
  haStates: HaEntityStateMap;
  visibleCameraEntityIds: string[] | null;
}) {
  const { locale, t } = useI18n();
  const [activeCameraEntityId, setActiveCameraEntityId] = useState<string | null>(null);

  const availableCameraEntities = useMemo(
    () => [...new Set([
      ...cameraEntityOptions,
      ...Object.keys(haStates).filter((id) => id.startsWith('camera.')),
    ])].filter((id) => id.startsWith('camera.')).sort((a, b) => a.localeCompare(b, locale)),
    [cameraEntityOptions, haStates, locale],
  );

  const cameraDeviceIdByEntityId = useMemo(
    () => new Map(haEntityRegistry.map((entry) => [entry.entityId, entry.deviceId])),
    [haEntityRegistry],
  );
  const selectedCameraEntityIds = useMemo(
    () => {
      const isReachable = (entityId: string) => !isEntityUnavailable(entityId, haStates[entityId]?.state);
      // Without a hand-picked list the page shows each camera once, on the
      // stream that answers. A hand-picked list is kept whole. Either way the
      // cameras that work come first.
      if (visibleCameraEntityIds === null) {
        return sortReachableFirst(
          pickOneEntityPerDevice(
            availableCameraEntities,
            (entityId) => cameraDeviceIdByEntityId.get(entityId),
            isReachable,
          ),
          isReachable,
        );
      }
      const availableIds = new Set(availableCameraEntities);
      return sortReachableFirst(
        visibleCameraEntityIds.filter((entityId) => availableIds.has(entityId)),
        isReachable,
      );
    },
    [availableCameraEntities, cameraDeviceIdByEntityId, haStates, visibleCameraEntityIds],
  );

  const cameras = useMemo(
    () =>
      selectedCameraEntityIds.map((entityId) =>
        buildSecurityCameraEntry(entityId, haStates[entityId], cameraPtzEntityIds, t)),
    [cameraPtzEntityIds, selectedCameraEntityIds, haStates, t],
  );
  const activeCamera = useMemo(
    () => cameras.find((camera) => camera.entityId === activeCameraEntityId) ?? null,
    [activeCameraEntityId, cameras],
  );

  const cameraSelectionOptions = useMemo(
    () =>
      availableCameraEntities.map((entityId) => ({
        entityId,
        name: resolveCameraFriendlyName(entityId, haStates[entityId]),
      })),
    [availableCameraEntities, haStates],
  );

  return {
    availableCameraEntities,
    selectedCameraEntityIds,
    cameras,
    activeCameraEntityId,
    setActiveCameraEntityId,
    activeCamera,
    cameraSelectionOptions,
  };
}
