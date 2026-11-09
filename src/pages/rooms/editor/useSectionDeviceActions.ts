// What the section editor changes: a device shown or hidden in the room, and
// devices added to the room, moved to another one or taken out of every room
// through Home Assistant's device and entity registries.
import React from 'react';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import { showMovedEntities, toggleHiddenEntity } from '../hiddenEntitiesModel';
import type { HiddenRoomEntitiesByRoom, RoomsCallApi, RoomsDashboardProps, RoomTab } from '../roomsTypes';
import { uniqueStrings } from '../roomTextModel';
import type { RoomSectionDeviceTarget } from '../sectionDeviceTargetsModel';
import type { RoomRegistriesView } from '../useRoomRegistries';
import type { SectionEditorState } from './useSectionEditorState';
import type { SectionEditorTargets } from './useSectionEditorTargets';

export function useSectionDeviceActions({
  canManageRooms,
  onCallApi,
  onRefreshRegistries,
  activeRoomTab,
  hiddenActiveRoomEntityIds,
  setHiddenRoomEntitiesByRoom,
  registries,
  editor,
  targets,
  rt,
}: {
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  onRefreshRegistries: RoomsDashboardProps['onRefreshRegistries'];
  activeRoomTab: RoomTab | null;
  hiddenActiveRoomEntityIds: Set<string>;
  setHiddenRoomEntitiesByRoom: (update: (current: HiddenRoomEntitiesByRoom) => HiddenRoomEntitiesByRoom) => void;
  registries: RoomRegistriesView;
  editor: SectionEditorState;
  targets: SectionEditorTargets;
  rt: RoomsTranslator;
}) {
  const { registryEntityByEntityId, applyOptimisticRegistryAreaUpdate } = registries;
  const {
    setEditingRoomSection,
    setSelectedSectionTargetIds,
    setSelectedSectionAddTargetIds,
    setIsSectionTargetSelectionMode,
    setSectionActionBusy,
    setSectionActionError,
    setSectionEditorPane,
    setSectionMoveTargetAreaId,
    sectionMoveTargetAreaId,
  } = editor;
  const { selectedSectionTargets, selectedSectionAddTargets } = targets;

  const refreshRegistrySnapshot = React.useCallback(async () => {
    await onRefreshRegistries?.();
  }, [onRefreshRegistries]);

  const assignSectionTargetsToArea = React.useCallback(
    async (sectionTargets: RoomSectionDeviceTarget[], nextAreaId: string | null) => {
      if (!canManageRooms || !onCallApi || sectionTargets.length === 0) {
        return false;
      }
      setSectionActionBusy(true);
      setSectionActionError(null);
      const normalizedAreaId = nextAreaId && nextAreaId.trim().length > 0 ? nextAreaId : null;
      try {
        for (const target of sectionTargets) {
          if (target.kind === 'device' && target.deviceId) {
            const deviceResult = await onCallApi({
              type: 'config/device_registry/update',
              device_id: target.deviceId,
              area_id: normalizedAreaId,
            });
            if (deviceResult === null) {
              throw new Error('device update failed');
            }

            const directEntityIds = target.entityIds.filter((entityId) => registryEntityByEntityId.get(entityId)?.areaId);
            for (const entityId of directEntityIds) {
              const entityResult = await onCallApi({
                type: 'config/entity_registry/update',
                entity_id: entityId,
                area_id: normalizedAreaId,
              });
              if (entityResult === null) {
                throw new Error('entity update failed');
              }
            }
            continue;
          }

          for (const entityId of target.entityIds) {
            const entityResult = await onCallApi({
              type: 'config/entity_registry/update',
              entity_id: entityId,
              area_id: normalizedAreaId,
            });
            if (entityResult === null) {
              throw new Error('entity update failed');
            }
          }
        }

        applyOptimisticRegistryAreaUpdate(sectionTargets, normalizedAreaId);
        const movedEntityIds = new Set(sectionTargets.flatMap((target) => target.entityIds));
        if (normalizedAreaId === activeRoomTab?.id) {
          const roomId = activeRoomTab.id;
          setHiddenRoomEntitiesByRoom((current) => showMovedEntities(current, roomId, movedEntityIds));
        }
        setEditingRoomSection((current) => {
          if (!current || activeRoomTab?.source !== 'ha') {
            return current;
          }
          const nextEntityIds =
            normalizedAreaId === activeRoomTab.id
              ? uniqueStrings([...current.entityIds, ...Array.from(movedEntityIds)])
              : current.entityIds.filter((entityId) => !movedEntityIds.has(entityId));
          return { ...current, entityIds: nextEntityIds };
        });
        setSelectedSectionTargetIds({});
        setSelectedSectionAddTargetIds({});
        setIsSectionTargetSelectionMode(false);
        void refreshRegistrySnapshot().catch(() => undefined);
        return true;
      } catch {
        setSectionActionError(rt('devicesUpdateFailed'));
        return false;
      } finally {
        setSectionActionBusy(false);
      }
    },
    [
      activeRoomTab,
      applyOptimisticRegistryAreaUpdate,
      canManageRooms,
      onCallApi,
      refreshRegistrySnapshot,
      registryEntityByEntityId,
      rt,
      setEditingRoomSection,
      setHiddenRoomEntitiesByRoom,
      setIsSectionTargetSelectionMode,
      setSectionActionBusy,
      setSectionActionError,
      setSelectedSectionAddTargetIds,
      setSelectedSectionTargetIds,
    ],
  );

  const toggleRoomEntityVisibility = React.useCallback((entityId: string) => {
    if (!canManageRooms || !activeRoomTab || activeRoomTab.source !== 'ha') {
      return;
    }
    const roomId = activeRoomTab.id;
    setHiddenRoomEntitiesByRoom((current) => toggleHiddenEntity(current, roomId, entityId));
    setSectionActionError(null);
  }, [activeRoomTab, canManageRooms, setHiddenRoomEntitiesByRoom, setSectionActionError]);

  const removeSelectedSectionTargets = () => void assignSectionTargetsToArea(selectedSectionTargets, null);

  const canAddSelectedTargets = activeRoomTab?.source === 'ha' && selectedSectionAddTargets.length > 0;
  const addSelectedSectionTargets = async () => {
    if (!canAddSelectedTargets || !activeRoomTab) {
      return;
    }
    // A device already in this room was only hidden: showing it again
    // is all adding it means.
    selectedSectionAddTargets
      .filter((target) => target.areaId === activeRoomTab.id)
      .forEach((target) => {
        target.entityIds.forEach((entityId) => {
          if (hiddenActiveRoomEntityIds.has(entityId)) {
            toggleRoomEntityVisibility(entityId);
          }
        });
      });
    const targetsToAssign = selectedSectionAddTargets.filter((target) => target.areaId !== activeRoomTab.id);
    const success =
      targetsToAssign.length === 0 ? true : await assignSectionTargetsToArea(targetsToAssign, activeRoomTab.id);
    if (success) {
      setSelectedSectionAddTargetIds({});
      setSectionEditorPane('list');
    }
  };

  const canMoveSelectedTargets =
    selectedSectionTargets.length > 0 && Boolean(sectionMoveTargetAreaId) && sectionMoveTargetAreaId !== activeRoomTab?.id;
  const moveSelectedSectionTargets = async () => {
    if (!canMoveSelectedTargets) {
      setSectionActionError(rt('destinationRequired'));
      return;
    }
    const success = await assignSectionTargetsToArea(selectedSectionTargets, sectionMoveTargetAreaId);
    if (success) {
      setSectionEditorPane('list');
      setSectionMoveTargetAreaId('');
    }
  };

  return {
    toggleRoomEntityVisibility,
    removeSelectedSectionTargets,
    canAddSelectedTargets,
    addSelectedSectionTargets,
    canMoveSelectedTargets,
    moveSelectedSectionTargets,
  };
}

export type SectionDeviceActions = ReturnType<typeof useSectionDeviceActions>;
