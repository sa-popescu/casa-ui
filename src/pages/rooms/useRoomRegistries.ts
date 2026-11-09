// The entity, device and floor registries as the Rooms page reads them, with
// the lookups built from them and the optimistic change a device move makes
// before Home Assistant reports it back.
import React from 'react';
import type { RoomRegistryEntity } from '../../compact/rooms/roomTileModel';
import { isPhoneAppSensor } from '../../services/roomEntityPolicy';
import {
  buildRegistrySnapshot,
  parseHaFloorList,
  type HaFloorEntry,
  type HaRegistryDeviceEntry,
  type HaRegistryEntityEntry,
} from './haRegistryModel';
import type { RoomsRegistries } from './roomsTypes';
import { planRegistryAreaChange, type RoomSectionDeviceTarget } from './sectionDeviceTargetsModel';

export function useRoomRegistries({
  haConnected,
  registries,
}: {
  haConnected: boolean;
  registries: RoomsRegistries | undefined;
}) {
  const [haFloors, setHaFloors] = React.useState<HaFloorEntry[]>([]);
  const [isLoadingAreaMetadata, setIsLoadingAreaMetadata] = React.useState(false);
  const [hasLoadedRegistryMetadata, setHasLoadedRegistryMetadata] = React.useState(false);
  const [hasLoadedFloorMetadata, setHasLoadedFloorMetadata] = React.useState(false);
  const [entityAreaByEntityId, setEntityAreaByEntityId] = React.useState<Record<string, string>>({});
  const [registryEntityEntries, setRegistryEntityEntries] = React.useState<HaRegistryEntityEntry[]>([]);
  const [registryDeviceEntries, setRegistryDeviceEntries] = React.useState<HaRegistryDeviceEntry[]>([]);

  // The entity and device registries come from the board's registry service,
  // which keeps them current through Home Assistant's registry events.
  const entityRegistryState = registries?.entity;
  const deviceRegistryState = registries?.device;
  React.useEffect(() => {
    if (!haConnected || !entityRegistryState || !deviceRegistryState) {
      setEntityAreaByEntityId({});
      setRegistryEntityEntries([]);
      setRegistryDeviceEntries([]);
      setHasLoadedRegistryMetadata(true);
      return;
    }
    if (!entityRegistryState.loaded || !deviceRegistryState.loaded) {
      setHasLoadedRegistryMetadata(false);
      return;
    }
    const snapshot = buildRegistrySnapshot(entityRegistryState.payload, deviceRegistryState.payload);
    setEntityAreaByEntityId(snapshot.entityAreaByEntityId);
    setRegistryEntityEntries(snapshot.registryEntities);
    setRegistryDeviceEntries(snapshot.registryDevices);
    setHasLoadedRegistryMetadata(true);
  }, [deviceRegistryState, entityRegistryState, haConnected]);

  // The floors, from the same registry service.
  const floorRegistryState = registries?.floor;
  React.useEffect(() => {
    if (!haConnected || !floorRegistryState) {
      setHaFloors([]);
      setIsLoadingAreaMetadata(false);
      setHasLoadedFloorMetadata(true);
      return;
    }
    if (!floorRegistryState.loaded) {
      setIsLoadingAreaMetadata(true);
      setHasLoadedFloorMetadata(false);
      return;
    }
    setHaFloors(parseHaFloorList(floorRegistryState.payload));
    setIsLoadingAreaMetadata(false);
    setHasLoadedFloorMetadata(true);
  }, [floorRegistryState, haConnected]);

  // The companion app's sensors describe the phone, not the room it was put in.
  const phoneAppSensorIds = React.useMemo(
    () =>
      new Set(
        registryEntityEntries
          .filter((entry) => isPhoneAppSensor(entry.entityId, entry.platform))
          .map((entry) => entry.entityId),
      ),
    [registryEntityEntries],
  );
  const registryDeviceIdByEntityId = React.useMemo(
    () => new Map(registryEntityEntries.map((entry) => [entry.entityId, entry.deviceId])),
    [registryEntityEntries],
  );
  const registryEntityByEntityId = React.useMemo(
    () => new Map(registryEntityEntries.map((entry) => [entry.entityId, entry])),
    [registryEntityEntries],
  );
  const registryDeviceById = React.useMemo(
    () => new Map(registryDeviceEntries.map((entry) => [entry.id, entry])),
    [registryDeviceEntries],
  );
  const roomRegistryByEntityId = React.useMemo(
    () =>
      new Map<string, RoomRegistryEntity>(
        registryEntityEntries.map((entry) => [
          entry.entityId,
          {
            entityId: entry.entityId,
            deviceId: entry.deviceId,
            entityCategory: entry.entityCategory,
            hiddenBy: entry.hiddenBy,
          },
        ]),
      ),
    [registryEntityEntries],
  );

  const applyOptimisticRegistryAreaUpdate = React.useCallback(
    (targets: RoomSectionDeviceTarget[], nextAreaId: string | null) => {
      const { targetDeviceIds, directlyUpdatedEntityIds, affectedEntityIds } = planRegistryAreaChange(
        targets,
        registryEntityEntries,
      );

      setRegistryDeviceEntries((current) =>
        current.map((device) => (targetDeviceIds.has(device.id) ? { ...device, areaId: nextAreaId } : device)),
      );
      setRegistryEntityEntries((current) =>
        current.map((entry) =>
          directlyUpdatedEntityIds.has(entry.entityId) ? { ...entry, areaId: nextAreaId } : entry,
        ),
      );
      setEntityAreaByEntityId((current) => {
        const next = { ...current };
        affectedEntityIds.forEach((entityId) => {
          if (nextAreaId) {
            next[entityId] = nextAreaId;
            return;
          }
          delete next[entityId];
        });
        return next;
      });
    },
    [registryEntityEntries],
  );

  return {
    haFloors,
    setHaFloors,
    isLoadingAreaMetadata,
    hasLoadedRegistryMetadata,
    hasLoadedFloorMetadata,
    entityAreaByEntityId,
    registryEntityEntries,
    phoneAppSensorIds,
    registryDeviceIdByEntityId,
    registryEntityByEntityId,
    registryDeviceById,
    roomRegistryByEntityId,
    applyOptimisticRegistryAreaUpdate,
  };
}

export type RoomRegistriesView = ReturnType<typeof useRoomRegistries>;
