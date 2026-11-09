// The entities of the room the page shows, sorted into buckets: all of them,
// which the section editor lists, and the ones the room view draws, without
// those the owner hid and those Home Assistant reports as unavailable.
import React from 'react';
import { isEntityUnavailable } from '../../services/entityAvailability';
import { pickOneEntityPerDevice } from '../../services/roomEntityPolicy';
import type { HaEntityStateMap } from '../../types/ha';
import { createEmptyBuckets, filterRoomEntityBuckets, groupEntitiesByArea } from './roomBucketsModel';
import type { HiddenRoomEntitiesByRoom, RoomEntityBuckets, RoomTab } from './roomsTypes';
import type { RoomRegistriesView } from './useRoomRegistries';

export function useRoomEntities({
  activeRoomTab,
  haStates,
  hiddenRoomEntitiesByRoom,
  registries,
}: {
  activeRoomTab: RoomTab | null;
  haStates: HaEntityStateMap;
  hiddenRoomEntitiesByRoom: HiddenRoomEntitiesByRoom;
  registries: RoomRegistriesView;
}) {
  const { entityAreaByEntityId, phoneAppSensorIds, registryDeviceIdByEntityId } = registries;

  const bucketsByAreaId = React.useMemo<Record<string, RoomEntityBuckets>>(
    () => groupEntitiesByArea(Object.keys(haStates), entityAreaByEntityId, (entityId) => phoneAppSensorIds.has(entityId)),
    [entityAreaByEntityId, haStates, phoneAppSensorIds],
  );

  const activeBuckets = React.useMemo(() => {
    if (!activeRoomTab || activeRoomTab.source !== 'ha') {
      return createEmptyBuckets();
    }
    return bucketsByAreaId[activeRoomTab.id] ?? createEmptyBuckets();
  }, [activeRoomTab, bucketsByAreaId]);
  const hiddenActiveRoomEntityIds = React.useMemo(
    () => new Set(activeRoomTab ? hiddenRoomEntitiesByRoom[activeRoomTab.id] ?? [] : []),
    [activeRoomTab, hiddenRoomEntitiesByRoom],
  );
  /**
   * Entities Home Assistant reports as unavailable, or as unknown in a domain
   * where unknown means broken rather than "never used". They leave the room
   * view entirely and come back by themselves when the device does. Each
   * section says how many it is holding back, and the section editor, which
   * reads the unfiltered buckets, still lists them.
   */
  const unavailableActiveRoomEntityIds = React.useMemo(() => {
    const ids = new Set<string>();
    Object.values(activeBuckets).forEach((bucket: string[]) => {
      bucket.forEach((entityId) => {
        if (isEntityUnavailable(entityId, haStates[entityId]?.state)) ids.add(entityId);
      });
    });
    return ids;
  }, [activeBuckets, haStates]);
  const visibleActiveBuckets = React.useMemo(() => {
    const visible = filterRoomEntityBuckets(
      activeBuckets,
      (entityId) => !hiddenActiveRoomEntityIds.has(entityId) && !unavailableActiveRoomEntityIds.has(entityId),
    );
    // A camera registers one entity per stream. The room shows each camera once.
    return {
      ...visible,
      cameras: pickOneEntityPerDevice(visible.cameras, (entityId) => registryDeviceIdByEntityId.get(entityId)),
    };
  }, [activeBuckets, hiddenActiveRoomEntityIds, registryDeviceIdByEntityId, unavailableActiveRoomEntityIds]);
  const roomEntityIds = React.useMemo(() => Object.values(activeBuckets).flat(), [activeBuckets]);

  return {
    activeBuckets,
    hiddenActiveRoomEntityIds,
    unavailableActiveRoomEntityIds,
    visibleActiveBuckets,
    roomEntityIds,
  };
}

export type RoomEntities = ReturnType<typeof useRoomEntities>;
