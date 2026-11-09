// Saving the organizer's drafts once the user confirms on the review tab, one
// registry message at a time: floors first, then rooms (which may sit on a
// floor just created), then entities (which may sit in a room just created).
// After a failure the registries are read again before another attempt, so a
// floor or room that was created is not created twice.
import { useState } from 'react';
import type { OnboardingTranslator } from '../useOnboardingTranslator';
import {
  entityRegistryMessage,
  findInvalidDraftStep,
  floorRegistryMessage,
  parseCreatedId,
  roomRegistryMessage,
  type FloorDraft,
  type OrganizerChanges,
  type OrganizerStep,
  type RoomDraft,
} from './organizerModel';
import { settleRequest, type CallApi } from './organizerRequests';

export function useOrganizerSave({
  callApi,
  canManage,
  floors,
  rooms,
  changes,
  setStep,
  loadOrganization,
  onComplete,
  ot,
}: {
  callApi: CallApi;
  canManage: boolean;
  floors: FloorDraft[];
  rooms: RoomDraft[];
  changes: OrganizerChanges;
  setStep: (step: OrganizerStep) => void;
  loadOrganization: () => Promise<void>;
  onComplete: () => void;
  ot: OnboardingTranslator;
}) {
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const { changedFloors, changedRooms, changedEntities, totalChanges } = changes;

  const applyOrganization = async () => {
    if (!canManage || saving) return;
    const invalidStep = findInvalidDraftStep(floors, rooms);
    if (invalidStep) {
      setSaveError(ot(invalidStep === 'floors' ? 'organizer.error.floors' : 'organizer.error.rooms'));
      setStep(invalidStep);
      return;
    }

    setSaving(true);
    setSaveError('');
    setSaveProgress(4);
    const floorIdByKey = new Map(floors.filter((floor) => floor.floorId).map((floor) => [floor.key, floor.floorId!]));
    const areaIdByKey = new Map(rooms.filter((room) => room.areaId).map((room) => [room.key, room.areaId!]));
    const operationCount = Math.max(1, totalChanges);
    let completedOperations = 0;
    const advance = () => {
      completedOperations += 1;
      setSaveProgress(Math.min(96, Math.round((completedOperations / operationCount) * 100)));
    };

    try {
      for (const floor of changedFloors) {
        const result = await settleRequest(callApi(floorRegistryMessage(floor)), 12000);
        if (result === null) throw new Error('floor');
        if (floor.isNew) {
          const createdId = parseCreatedId(result, 'floor_id');
          if (!createdId) throw new Error('floor');
          floorIdByKey.set(floor.key, createdId);
        }
        advance();
      }

      for (const room of changedRooms) {
        const result = await settleRequest(callApi(roomRegistryMessage(room, floorIdByKey)), 12000);
        if (result === null) throw new Error('room');
        if (room.isNew) {
          const createdId = parseCreatedId(result, 'area_id');
          if (!createdId) throw new Error('room');
          areaIdByKey.set(room.key, createdId);
        }
        advance();
      }

      for (const entity of changedEntities) {
        const result = await settleRequest(callApi(entityRegistryMessage(entity, areaIdByKey)), 12000);
        if (result === null) throw new Error('entity');
        advance();
      }

      setSaveProgress(100);
      onComplete();
    } catch {
      setSaveError(ot('organizer.error.save'));
      await loadOrganization();
    } finally {
      setSaving(false);
    }
  };

  return { saveError, saving, saveProgress, applyOrganization };
}
