// The rows the section editor lists: the devices of the section it edits, the
// devices its "add devices" pane can offer (filtered by the search), and the
// ones selected in each.
import React from 'react';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { RoomTab } from '../roomsTypes';
import {
  buildSectionDeviceTargets as buildTargets,
  filterTargetsBySearch,
  isSectionAddCandidate,
  selectSectionAddCandidateIds,
} from '../sectionDeviceTargetsModel';
import type { RoomRegistriesView } from '../useRoomRegistries';
import type { SectionEditorState } from './useSectionEditorState';

export function useSectionEditorTargets({
  editor,
  registries,
  haStates,
  hiddenActiveRoomEntityIds,
  activeRoomTab,
  areaById,
  rt,
}: {
  editor: SectionEditorState;
  registries: RoomRegistriesView;
  haStates: HaEntityStateMap;
  hiddenActiveRoomEntityIds: Set<string>;
  activeRoomTab: RoomTab | null;
  areaById: Map<string, HaArea>;
  rt: RoomsTranslator;
}) {
  const { editingRoomSection, selectedSectionTargetIds, selectedSectionAddTargetIds, sectionDeviceSearch } = editor;
  const { entityAreaByEntityId, registryEntityEntries, registryEntityByEntityId, registryDeviceById } = registries;

  const buildSectionDeviceTargets = React.useCallback(
    (entityIds: string[]) =>
      buildTargets(entityIds, {
        haStates,
        hiddenEntityIds: hiddenActiveRoomEntityIds,
        registryEntityByEntityId,
        registryDeviceById,
        entityAreaByEntityId,
        rt,
      }),
    [entityAreaByEntityId, haStates, hiddenActiveRoomEntityIds, registryDeviceById, registryEntityByEntityId, rt],
  );

  const sectionEditTargets = React.useMemo(
    () => (editingRoomSection ? buildSectionDeviceTargets(editingRoomSection.entityIds) : []),
    [buildSectionDeviceTargets, editingRoomSection],
  );
  const selectedSectionTargets = React.useMemo(
    () => sectionEditTargets.filter((target) => selectedSectionTargetIds[target.id]),
    [sectionEditTargets, selectedSectionTargetIds],
  );
  const sectionAddCandidates = React.useMemo(() => {
    if (!editingRoomSection || activeRoomTab?.source !== 'ha') {
      return [];
    }
    const candidateEntityIds = selectSectionAddCandidateIds(registryEntityEntries, {
      haStates,
      sectionId: editingRoomSection.id,
      roomId: activeRoomTab.id,
      entityAreaByEntityId,
      hiddenEntityIds: hiddenActiveRoomEntityIds,
    });
    return buildSectionDeviceTargets(candidateEntityIds).filter((target) =>
      isSectionAddCandidate(target, activeRoomTab.id, hiddenActiveRoomEntityIds),
    );
  }, [
    activeRoomTab,
    buildSectionDeviceTargets,
    editingRoomSection,
    entityAreaByEntityId,
    haStates,
    hiddenActiveRoomEntityIds,
    registryEntityEntries,
  ]);
  const visibleSectionAddCandidates = React.useMemo(
    () =>
      filterTargetsBySearch(sectionAddCandidates, sectionDeviceSearch, (target) =>
        target.areaId ? areaById.get(target.areaId)?.name ?? '' : rt('unassignedRoom'),
      ),
    [areaById, rt, sectionAddCandidates, sectionDeviceSearch],
  );
  const selectedSectionAddTargets = React.useMemo(
    () => sectionAddCandidates.filter((target) => selectedSectionAddTargetIds[target.id]),
    [sectionAddCandidates, selectedSectionAddTargetIds],
  );

  return {
    sectionEditTargets,
    selectedSectionTargets,
    visibleSectionAddCandidates,
    selectedSectionAddTargets,
  };
}

export type SectionEditorTargets = ReturnType<typeof useSectionEditorTargets>;
