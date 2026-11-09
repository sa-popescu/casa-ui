// The floor sheet: choosing the floor the page shows and, for a user who
// manages rooms, creating, editing, reordering and deleting Home Assistant's
// floors.
import React from 'react';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import { parseHaFloorEntry, type HaFloorEntry } from '../haRegistryModel';
import {
  buildFloorCreatePayload,
  buildFloorDraft,
  buildFloorUpdatePayload,
  EMPTY_FLOOR_DRAFT,
  withoutKey,
  type FloorAction,
  type FloorDraft,
} from '../roomFormsModel';
import type { RoomsCallApi } from '../roomsTypes';
import { normalizeRoomName, parseOptionalInteger, uniqueStrings } from '../roomTextModel';
import type { RoomCatalog } from '../useRoomCatalog';
import type { RoomPropertyScope } from '../useRoomPropertyScope';
import type { RoomSelection } from '../useRoomSelection';

export function useFloorManager({
  canManageRooms,
  onCallApi,
  catalog,
  scope,
  selection,
  setHaFloors,
  rt,
}: {
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  catalog: RoomCatalog;
  scope: RoomPropertyScope;
  selection: RoomSelection;
  // Applies a new floor order before the registry reports it.
  setHaFloors: (floors: HaFloorEntry[]) => void;
  rt: RoomsTranslator;
}) {
  const { effectiveHaFloors, setCreatedHaFloors, setDeletedHaFloorIds } = catalog;
  const { propertyFloors } = scope;
  const { selectedFloorId, setSelectedFloorId } = selection;
  const [isFloorLayerOpen, setIsFloorLayerOpen] = React.useState(false);
  const [editingFloorId, setEditingFloorId] = React.useState<string | null>(null);
  const [floorDraftById, setFloorDraftById] = React.useState<Record<string, FloorDraft>>({});
  const [floorActionById, setFloorActionById] = React.useState<Record<string, FloorAction>>({});
  const [floorErrorById, setFloorErrorById] = React.useState<Record<string, string>>({});
  const [floorDeleteCandidate, setFloorDeleteCandidate] = React.useState<HaFloorEntry | null>(null);
  const [isAddingFloor, setIsAddingFloor] = React.useState(false);
  const [newFloorDraft, setNewFloorDraft] = React.useState<FloorDraft>(EMPTY_FLOOR_DRAFT);
  const [isCreatingFloor, setIsCreatingFloor] = React.useState(false);
  const [floorCreateError, setFloorCreateError] = React.useState<string | null>(null);

  // A user who may no longer manage rooms loses the floor forms.
  React.useEffect(() => {
    if (canManageRooms) {
      return;
    }
    setIsAddingFloor(false);
    setEditingFloorId(null);
    setFloorDeleteCandidate(null);
  }, [canManageRooms]);

  const chooseFloor = (floorId: string) => {
    setSelectedFloorId(floorId);
    setIsFloorLayerOpen(false);
  };

  const resetFloorCreateForm = () => {
    setIsAddingFloor(false);
    setNewFloorDraft(EMPTY_FLOOR_DRAFT);
    setFloorCreateError(null);
  };

  const startEditFloor = (floor: HaFloorEntry) => {
    if (!canManageRooms) {
      return;
    }
    setEditingFloorId(floor.floor_id);
    setFloorDraftById((current) => ({ ...current, [floor.floor_id]: buildFloorDraft(floor) }));
    setFloorErrorById((current) => withoutKey(current, floor.floor_id));
  };

  const createHaFloor = async () => {
    if (!canManageRooms || !onCallApi) {
      setFloorCreateError(rt('haUnavailable'));
      return;
    }
    const nextName = normalizeRoomName(newFloorDraft.name);
    if (!nextName) {
      setFloorCreateError(rt('floorNameRequired'));
      return;
    }
    const nextLevel = parseOptionalInteger(newFloorDraft.level);
    if (nextLevel === undefined) {
      setFloorCreateError(rt('levelMustBeInteger'));
      return;
    }

    setIsCreatingFloor(true);
    setFloorCreateError(null);
    try {
      const createdFloor = parseHaFloorEntry(
        await onCallApi(buildFloorCreatePayload(nextName, newFloorDraft, nextLevel)),
      );
      if (!createdFloor) {
        setFloorCreateError(rt('floorCreateFailed'));
        return;
      }
      setCreatedHaFloors((current) => {
        const withoutDuplicate = current.filter((floor) => floor.floor_id !== createdFloor.floor_id);
        return [...withoutDuplicate, createdFloor];
      });
      setDeletedHaFloorIds((current) => current.filter((id) => id !== createdFloor.floor_id));
      setSelectedFloorId(createdFloor.floor_id);
      resetFloorCreateForm();
      setIsFloorLayerOpen(false);
    } catch {
      setFloorCreateError(rt('floorCreateFailed'));
    } finally {
      setIsCreatingFloor(false);
    }
  };

  const saveHaFloor = async (floorId: string) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }
    const draft = floorDraftById[floorId];
    if (!draft) {
      return;
    }
    const nextName = normalizeRoomName(draft.name);
    if (!nextName) {
      setFloorErrorById((current) => ({ ...current, [floorId]: rt('floorNameRequired') }));
      return;
    }
    const nextLevel = parseOptionalInteger(draft.level);
    if (nextLevel === undefined) {
      setFloorErrorById((current) => ({ ...current, [floorId]: rt('levelMustBeInteger') }));
      return;
    }

    setFloorActionById((current) => ({ ...current, [floorId]: 'saving' }));
    setFloorErrorById((current) => withoutKey(current, floorId));

    try {
      const updatedFloor = parseHaFloorEntry(
        await onCallApi(buildFloorUpdatePayload(floorId, nextName, draft, nextLevel)),
      );
      if (!updatedFloor) {
        setFloorErrorById((current) => ({
          ...current,
          [floorId]: rt('floorSaveFailed'),
        }));
        return;
      }
      setCreatedHaFloors((current) => {
        const withoutDuplicate = current.filter((floor) => floor.floor_id !== updatedFloor.floor_id);
        return [...withoutDuplicate, updatedFloor];
      });
      setEditingFloorId(null);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floorId]: rt('floorSaveFailed'),
      }));
    } finally {
      setFloorActionById((current) => withoutKey(current, floorId));
    }
  };

  const reorderHaFloor = async (floorId: string, direction: -1 | 1) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }
    // The list shows one property, so "up" and "down" mean the previous and
    // next floor of that property. Home Assistant stores one flat order, so
    // the move is applied there as a swap of the two floors' positions, which
    // leaves the other property's floors exactly where they were.
    const propertyIndex = propertyFloors.findIndex((floor) => floor.floor_id === floorId);
    const neighbourFloor = propertyIndex < 0 ? undefined : propertyFloors[propertyIndex + direction];
    if (!neighbourFloor) {
      return;
    }
    const currentIndex = effectiveHaFloors.findIndex((floor) => floor.floor_id === floorId);
    const neighbourIndex = effectiveHaFloors.findIndex(
      (floor) => floor.floor_id === neighbourFloor.floor_id,
    );
    const currentHaFloor = effectiveHaFloors[currentIndex];
    const neighbourHaFloor = effectiveHaFloors[neighbourIndex];
    if (!currentHaFloor || !neighbourHaFloor) {
      return;
    }
    const nextFloors = [...effectiveHaFloors];
    nextFloors[currentIndex] = neighbourHaFloor;
    nextFloors[neighbourIndex] = currentHaFloor;

    setFloorActionById((current) => ({ ...current, [floorId]: 'reordering' }));
    setFloorErrorById((current) => withoutKey(current, floorId));

    try {
      await onCallApi({
        type: 'config/floor_registry/reorder',
        floor_ids: nextFloors.map((floor) => floor.floor_id),
      });
      setHaFloors(nextFloors);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floorId]: rt('floorReorderFailed'),
      }));
    } finally {
      setFloorActionById((current) => withoutKey(current, floorId));
    }
  };

  const removeHaFloor = async (floor: HaFloorEntry) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }

    setFloorActionById((current) => ({ ...current, [floor.floor_id]: 'deleting' }));
    setFloorErrorById((current) => withoutKey(current, floor.floor_id));

    try {
      await onCallApi({
        type: 'config/floor_registry/delete',
        floor_id: floor.floor_id,
      });
      setDeletedHaFloorIds((current) => uniqueStrings([...current, floor.floor_id]));
      setCreatedHaFloors((current) => current.filter((entry) => entry.floor_id !== floor.floor_id));
      setFloorDraftById((current) => withoutKey(current, floor.floor_id));
      if (selectedFloorId === floor.floor_id) {
        setSelectedFloorId('all');
      }
      if (editingFloorId === floor.floor_id) {
        setEditingFloorId(null);
      }
      setFloorDeleteCandidate(null);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floor.floor_id]: rt('floorDeleteFailed'),
      }));
    } finally {
      setFloorActionById((current) => withoutKey(current, floor.floor_id));
    }
  };

  return {
    isFloorLayerOpen,
    setIsFloorLayerOpen,
    chooseFloor,
    editingFloorId,
    setEditingFloorId,
    floorDraftById,
    setFloorDraftById,
    floorActionById,
    floorErrorById,
    floorDeleteCandidate,
    setFloorDeleteCandidate,
    isAddingFloor,
    setIsAddingFloor,
    newFloorDraft,
    setNewFloorDraft,
    isCreatingFloor,
    floorCreateError,
    setFloorCreateError,
    resetFloorCreateForm,
    startEditFloor,
    createHaFloor,
    saveHaFloor,
    reorderHaFloor,
    removeHaFloor,
  };
}

export type FloorManager = ReturnType<typeof useFloorManager>;
