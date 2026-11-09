// The floors, rooms and entities the organizer edits. They are read from Home
// Assistant's registries when the step opens (and again after a failed save),
// then kept as local drafts: nothing reaches Home Assistant until the user
// confirms on the review tab (see useOrganizerSave).
import { useEffect, useRef, useState } from 'react';
import type { OnboardingTranslator } from '../useOnboardingTranslator';
import {
  parseDeviceAreas,
  parseEntities,
  parseFloors,
  parseRooms,
  registryList,
  type EntityDraft,
  type FloorDraft,
  type RoomDraft,
} from './organizerModel';
import { settleRequest, type CallApi } from './organizerRequests';

export function useOrganizerDrafts({
  callApi,
  canManage,
  ot,
}: {
  callApi: CallApi;
  canManage: boolean;
  ot: OnboardingTranslator;
}) {
  const [floors, setFloors] = useState<FloorDraft[]>([]);
  const [rooms, setRooms] = useState<RoomDraft[]>([]);
  const [entities, setEntities] = useState<EntityDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const loadNonceRef = useRef(0);

  const loadOrganization = async () => {
    const nonce = ++loadNonceRef.current;
    setLoading(true);
    setLoadError('');
    const [floorPayload, areaPayload, entityPayloadPrimary, devicePayloadPrimary] = await Promise.all([
      settleRequest(callApi({ type: 'config/floor_registry/list' }, { reportError: false })),
      settleRequest(callApi({ type: 'config/area_registry/list' }, { reportError: false })),
      settleRequest(callApi({ type: 'config/entity_registry/list' }, { reportError: false })),
      settleRequest(callApi({ type: 'config/device_registry/list' }, { reportError: false })),
    ]);
    if (nonce !== loadNonceRef.current) return;

    const [entityPayload, devicePayload] = await Promise.all([
      registryList(entityPayloadPrimary, 'entities').length > 0
        ? Promise.resolve(entityPayloadPrimary)
        : settleRequest(callApi({ type: 'config/entity_registry/list_for_display' }, { reportError: false })),
      registryList(devicePayloadPrimary, 'devices').length > 0
        ? Promise.resolve(devicePayloadPrimary)
        : settleRequest(callApi({ type: 'config/device_registry/list_for_display' }, { reportError: false })),
    ]);
    if (nonce !== loadNonceRef.current) return;

    const nextFloors = parseFloors(floorPayload);
    const nextRooms = parseRooms(areaPayload);
    const nextEntities = parseEntities(entityPayload, parseDeviceAreas(devicePayload));
    setFloors(nextFloors);
    setRooms(nextRooms);
    setEntities(nextEntities);
    setLoading(false);
    if (!areaPayload || nextEntities.length === 0) {
      setLoadError(ot('organizer.error.registries'));
    }
  };

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    const startId = window.setTimeout(() => void loadOrganization(), 0);
    return () => {
      window.clearTimeout(startId);
      loadNonceRef.current += 1;
    };
    // The API callback is stable for the lifetime of the setup connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callApi, canManage]);

  const addFloor = () => {
    const key = `new-floor-${Date.now()}-${Math.round(Math.random() * 1000)}`;
    setFloors((current) => [...current, { key, name: ot('organizer.newFloorName'), level: '', originalName: '', originalLevel: null, isNew: true }]);
  };
  const addRoom = () => {
    const key = `new-area-${Date.now()}-${Math.round(Math.random() * 1000)}`;
    setRooms((current) => [...current, { key, name: ot('organizer.newRoomName'), floorKey: '', originalName: '', originalFloorId: '', isNew: true }]);
  };
  // A floor or room added in this session can be removed again; whatever sat
  // on it is left without a floor or room.
  const removeDraftFloor = (floorKey: string) => {
    setFloors((current) => current.filter((item) => item.key !== floorKey));
    setRooms((current) => current.map((room) => (
      room.floorKey === floorKey ? { ...room, floorKey: '' } : room
    )));
  };
  const removeDraftRoom = (roomKey: string) => {
    setRooms((current) => current.filter((item) => item.key !== roomKey));
    setEntities((current) => current.map((entity) => (
      entity.areaKey === roomKey ? { ...entity, areaKey: '' } : entity
    )));
  };

  const updateFloor = (floorKey: string, patch: Partial<FloorDraft>) => {
    setFloors((current) => current.map((item) => item.key === floorKey ? { ...item, ...patch } : item));
  };
  const updateRoom = (roomKey: string, patch: Partial<RoomDraft>) => {
    setRooms((current) => current.map((item) => item.key === roomKey ? { ...item, ...patch } : item));
  };
  const updateEntity = (entityId: string, patch: Partial<EntityDraft>) => {
    setEntities((current) => current.map((item) => item.entityId === entityId ? { ...item, ...patch } : item));
  };

  return {
    floors,
    rooms,
    entities,
    loading,
    loadError,
    loadOrganization,
    addFloor,
    addRoom,
    removeDraftFloor,
    removeDraftRoom,
    updateFloor,
    updateRoom,
    updateEntity,
  };
}
