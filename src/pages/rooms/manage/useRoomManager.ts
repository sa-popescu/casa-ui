// The room manager sheet: its form, which creates a Home Assistant area or
// edits a room, and the deletion of a room behind a confirmation. Rooms are
// Home Assistant areas; the rooms this browser made before that rule can still
// be renamed and deleted.
import React from 'react';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../../types/ha';
import { getEntityFriendlyName } from '../entityLabelModel';
import { isAreaSensorEntityCandidate } from '../entityStateModel';
import { parseHaAreaEntry } from '../haRegistryModel';
import {
  buildAreaCreatePayload,
  buildAreaEditDraft,
  buildAreaUpdatePayload,
  EMPTY_AREA_CREATION_DRAFT,
  withoutKey,
  type AreaCreationDraft,
  type RoomDeleteCandidate,
  type RoomEditTarget,
} from '../roomFormsModel';
import type { RoomsCallApi, RoomTab } from '../roomsTypes';
import { normalizeRoomName, uniqueStrings } from '../roomTextModel';
import type { RoomCatalog } from '../useRoomCatalog';
import type { RoomSelection } from '../useRoomSelection';

export function useRoomManager({
  canManageRooms,
  haConnected,
  onCallApi,
  haStates,
  catalog,
  selection,
  rt,
}: {
  canManageRooms: boolean;
  haConnected: boolean;
  onCallApi: RoomsCallApi | undefined;
  haStates: HaEntityStateMap;
  catalog: RoomCatalog;
  selection: RoomSelection;
  rt: RoomsTranslator;
}) {
  const { setCustomRooms, setCreatedHaAreas, setDeletedHaAreaIds } = catalog;
  const { activeRoomId, setActiveRoomId, roomTabs } = selection;
  const [isManageOpen, setIsManageOpen] = React.useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = React.useState(false);
  const [isAreaCreateDetailsOpen, setIsAreaCreateDetailsOpen] = React.useState(false);
  const [editingRoom, setEditingRoom] = React.useState<RoomEditTarget | null>(null);
  const [newRoomName, setNewRoomName] = React.useState('');
  const [areaCreationDraft, setAreaCreationDraft] = React.useState<AreaCreationDraft>(EMPTY_AREA_CREATION_DRAFT);
  const [roomCreateError, setRoomCreateError] = React.useState<string | null>(null);
  const [roomDeleteCandidate, setRoomDeleteCandidate] = React.useState<RoomDeleteCandidate | null>(null);
  const [areaActionById, setAreaActionById] = React.useState<Record<string, 'saving' | 'deleting'>>({});
  const [areaErrorById, setAreaErrorById] = React.useState<Record<string, string>>({});

  // A user who may no longer manage rooms loses the sheet and what it had open.
  React.useEffect(() => {
    if (canManageRooms) {
      return;
    }
    setIsManageOpen(false);
    setRoomDeleteCandidate(null);
    setEditingRoom(null);
  }, [canManageRooms]);

  const resetRoomForm = React.useCallback(() => {
    setEditingRoom(null);
    setNewRoomName('');
    setAreaCreationDraft(EMPTY_AREA_CREATION_DRAFT);
    setRoomCreateError(null);
    setIsAreaCreateDetailsOpen(false);
  }, []);

  React.useEffect(() => {
    if (isManageOpen) {
      return;
    }
    resetRoomForm();
  }, [isManageOpen, resetRoomForm]);

  React.useEffect(() => {
    if (!isManageOpen) {
      return;
    }
    setAreaErrorById({});
  }, [isManageOpen]);

  const canUseHaAreaForm = Boolean(canManageRooms && haConnected && onCallApi);

  const temperatureEntityOptions = React.useMemo(
    () =>
      Object.entries(haStates)
        .filter(([entityId, state]) => isAreaSensorEntityCandidate(entityId, state, 'temperature'))
        .map(([entityId, state]) => ({ entityId, name: getEntityFriendlyName(entityId, state) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [haStates],
  );
  const humidityEntityOptions = React.useMemo(
    () =>
      Object.entries(haStates)
        .filter(([entityId, state]) => isAreaSensorEntityCandidate(entityId, state, 'humidity'))
        .map(([entityId, state]) => ({ entityId, name: getEntityFriendlyName(entityId, state) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [haStates],
  );

  // Rooms are Home Assistant areas. A room made while Home Assistant is out of
  // reach would only live in this browser, so new rooms wait for the connection.
  const addHaArea = async () => {
    if (!canUseHaAreaForm || !onCallApi) {
      return;
    }
    const normalized = normalizeRoomName(newRoomName);
    if (!normalized) {
      setRoomCreateError(rt('roomNameRequired'));
      return;
    }

    setRoomCreateError(null);
    setIsCreatingRoom(true);
    try {
      const createdArea = parseHaAreaEntry(await onCallApi(buildAreaCreatePayload(normalized, areaCreationDraft)));
      if (!createdArea) {
        setRoomCreateError(rt('areaCreateFailed'));
        return;
      }
      setCreatedHaAreas((current) => {
        const withoutDuplicate = current.filter((area) => area.area_id !== createdArea.area_id);
        return [...withoutDuplicate, createdArea];
      });
      setActiveRoomId(createdArea.area_id);
      resetRoomForm();
    } catch {
      setRoomCreateError(rt('areaCreateFailed'));
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const startEditRoom = (tab: RoomTab, haArea?: HaArea | null) => {
    if (!canManageRooms) {
      return;
    }
    if (tab.source === 'ha' && !haArea) {
      return;
    }
    setEditingRoom({ id: tab.id, source: tab.source });
    setActiveRoomId(tab.id);
    setRoomCreateError(null);
    setNewRoomName(tab.name);
    if (tab.source === 'ha' && haArea) {
      const draft = buildAreaEditDraft(haArea);
      setNewRoomName(draft.name);
      setAreaCreationDraft({
        floorId: draft.floorId,
        icon: draft.icon,
        aliases: draft.aliases,
        picture: draft.picture,
        temperatureEntityId: draft.temperatureEntityId,
        humidityEntityId: draft.humidityEntityId,
      });
      setIsAreaCreateDetailsOpen(true);
      return;
    }
    setAreaCreationDraft(EMPTY_AREA_CREATION_DRAFT);
    setIsAreaCreateDetailsOpen(false);
  };

  const saveRoomEdit = async () => {
    if (!canManageRooms || !editingRoom) {
      return;
    }
    const nextName = normalizeRoomName(newRoomName);
    if (!nextName) {
      setRoomCreateError(rt('roomNameRequired'));
      return;
    }

    setRoomCreateError(null);

    if (editingRoom.source === 'custom') {
      setCustomRooms((current) =>
        current.map((room) => (room.id === editingRoom.id ? { ...room, name: nextName } : room)),
      );
      setActiveRoomId(editingRoom.id);
      resetRoomForm();
      return;
    }

    if (!onCallApi) {
      setRoomCreateError(rt('haUnavailable'));
      return;
    }

    setAreaActionById((current) => ({ ...current, [editingRoom.id]: 'saving' }));
    setAreaErrorById((current) => withoutKey(current, editingRoom.id));

    try {
      const updatedArea = parseHaAreaEntry(
        await onCallApi(buildAreaUpdatePayload(editingRoom.id, nextName, areaCreationDraft)),
      );
      if (!updatedArea) {
        setRoomCreateError(rt('areaSaveFailed'));
        return;
      }
      setCreatedHaAreas((current) => {
        const withoutDuplicate = current.filter((area) => area.area_id !== updatedArea.area_id);
        return [...withoutDuplicate, updatedArea];
      });
      setDeletedHaAreaIds((current) => current.filter((id) => id !== updatedArea.area_id));
      setActiveRoomId(updatedArea.area_id);
      resetRoomForm();
    } catch {
      setRoomCreateError(rt('areaSaveFailed'));
    } finally {
      setAreaActionById((current) => withoutKey(current, editingRoom.id));
    }
  };

  const submitRoomForm = async () => {
    if (!canManageRooms) {
      return;
    }
    if (editingRoom) {
      await saveRoomEdit();
      return;
    }
    await addHaArea();
  };

  // A room made in this browser before rooms required Home Assistant.
  const removeCustomRoom = (roomId: string) => {
    if (!canManageRooms) {
      return;
    }
    setCustomRooms((current) => current.filter((room) => room.id !== roomId));
    if (editingRoom?.id === roomId) {
      resetRoomForm();
    }
    if (activeRoomId === roomId) {
      const nextRoom = roomTabs.find((tab) => tab.id !== roomId);
      setActiveRoomId(nextRoom?.id ?? '');
    }
    setRoomDeleteCandidate(null);
  };

  const removeHaArea = async (areaId: string) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }

    setAreaActionById((current) => ({ ...current, [areaId]: 'deleting' }));
    setAreaErrorById((current) => withoutKey(current, areaId));

    try {
      const result = await onCallApi({
        type: 'config/area_registry/delete',
        area_id: areaId,
      });
      if (result === null) {
        setAreaErrorById((current) => ({
          ...current,
          [areaId]: rt('areaDeleteFailed'),
        }));
        return;
      }
      setDeletedHaAreaIds((current) => uniqueStrings([...current, areaId]));
      setCreatedHaAreas((current) => current.filter((area) => area.area_id !== areaId));
      if (editingRoom?.id === areaId) {
        resetRoomForm();
      }
      if (activeRoomId === areaId) {
        const nextRoom = roomTabs.find((tab) => tab.id !== areaId);
        setActiveRoomId(nextRoom?.id ?? '');
      }
      setRoomDeleteCandidate(null);
    } catch {
      setAreaErrorById((current) => ({
        ...current,
        [areaId]: rt('areaDeleteFailed'),
      }));
    } finally {
      setAreaActionById((current) => withoutKey(current, areaId));
    }
  };

  return {
    isManageOpen,
    setIsManageOpen,
    canUseHaAreaForm,
    isCreatingRoom,
    isAreaCreateDetailsOpen,
    setIsAreaCreateDetailsOpen,
    editingRoom,
    newRoomName,
    setNewRoomName,
    areaCreationDraft,
    setAreaCreationDraft,
    roomCreateError,
    setRoomCreateError,
    roomDeleteCandidate,
    setRoomDeleteCandidate,
    areaActionById,
    areaErrorById,
    temperatureEntityOptions,
    humidityEntityOptions,
    resetRoomForm,
    startEditRoom,
    submitRoomForm,
    removeCustomRoom,
    removeHaArea,
  };
}

export type RoomManager = ReturnType<typeof useRoomManager>;
