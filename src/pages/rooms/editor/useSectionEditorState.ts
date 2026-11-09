// The section editor sheet as a small state machine: which section it edits,
// which pane it shows (the section's devices, the devices to add, or the rooms
// to move the selection to), what is selected, and its busy and error line.
// Switching rooms closes it.
import React from 'react';
import type { RoomsCallApi, RoomTab } from '../roomsTypes';
import { uniqueStrings } from '../roomTextModel';
import type { RoomSectionEditTarget, SectionEditorPane } from '../sectionDeviceTargetsModel';

// A section as the editor opens it.
export type EditableRoomSection = { id: string; label: string; editEntityIds: string[] };

function toggleSelection(current: Record<string, boolean>, targetId: string) {
  const next = { ...current };
  if (next[targetId]) {
    delete next[targetId];
  } else {
    next[targetId] = true;
  }
  return next;
}

export function useSectionEditorState({
  canManageRooms,
  haConnected,
  onCallApi,
  activeRoomId,
  activeRoomTab,
}: {
  canManageRooms: boolean;
  haConnected: boolean;
  onCallApi: RoomsCallApi | undefined;
  activeRoomId: string;
  activeRoomTab: RoomTab | null;
}) {
  const [editingRoomSection, setEditingRoomSection] = React.useState<RoomSectionEditTarget | null>(null);
  const [sectionEditorPane, setSectionEditorPane] = React.useState<SectionEditorPane>('list');
  const [isSectionTargetSelectionMode, setIsSectionTargetSelectionMode] = React.useState(false);
  const [selectedSectionTargetIds, setSelectedSectionTargetIds] = React.useState<Record<string, boolean>>({});
  const [selectedSectionAddTargetIds, setSelectedSectionAddTargetIds] = React.useState<Record<string, boolean>>({});
  const [sectionDeviceSearch, setSectionDeviceSearch] = React.useState('');
  const [sectionMoveTargetAreaId, setSectionMoveTargetAreaId] = React.useState('');
  const [sectionActionBusy, setSectionActionBusy] = React.useState(false);
  const [sectionActionError, setSectionActionError] = React.useState<string | null>(null);

  // A user who may no longer manage rooms loses the editor.
  React.useEffect(() => {
    if (canManageRooms) {
      return;
    }
    setEditingRoomSection(null);
    setIsSectionTargetSelectionMode(false);
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setSectionEditorPane('list');
    setSectionActionError(null);
  }, [canManageRooms]);

  React.useEffect(() => {
    setEditingRoomSection(null);
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setSectionEditorPane('list');
    setSectionDeviceSearch('');
    setSectionMoveTargetAreaId('');
    setSectionActionError(null);
  }, [activeRoomId]);

  const canOpenActiveHaRoomSection = Boolean(
    canManageRooms && activeRoomTab?.source === 'ha' && haConnected && onCallApi,
  );
  const canEditActiveHaRoom = Boolean(canOpenActiveHaRoomSection && canManageRooms);

  const startEditRoomSection = React.useCallback(
    (target: RoomSectionEditTarget, pane: SectionEditorPane = 'list') => {
      if (!canOpenActiveHaRoomSection) {
        return;
      }
      setEditingRoomSection({
        ...target,
        entityIds: uniqueStrings(target.entityIds),
      });
      setSelectedSectionTargetIds({});
      setSelectedSectionAddTargetIds({});
      setIsSectionTargetSelectionMode(false);
      setSectionEditorPane(pane);
      setSectionDeviceSearch('');
      setSectionMoveTargetAreaId('');
      setSectionActionError(null);
    },
    [canOpenActiveHaRoomSection],
  );

  const openSectionEditor = (section: EditableRoomSection, pane: SectionEditorPane = 'list') =>
    startEditRoomSection({ id: section.id, label: section.label, entityIds: section.editEntityIds }, pane);

  const closeSectionEditor = () => {
    if (sectionActionBusy) {
      return;
    }
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setIsSectionTargetSelectionMode(false);
    setSectionEditorPane('list');
    setEditingRoomSection(null);
  };

  const enterSectionSelectionMode = () => {
    if (!canEditActiveHaRoom) {
      return;
    }
    setIsSectionTargetSelectionMode(true);
    setSelectedSectionTargetIds({});
    setSectionActionError(null);
  };

  const cancelSectionTargetSelection = () => {
    setIsSectionTargetSelectionMode(false);
    setSelectedSectionTargetIds({});
    setSectionActionError(null);
  };

  const toggleSectionTargetSelection = (targetId: string) => {
    if (!canManageRooms) {
      return;
    }
    setSelectedSectionTargetIds((current) => toggleSelection(current, targetId));
    setSectionActionError(null);
  };

  const toggleSectionAddTargetSelection = (targetId: string) => {
    if (!canManageRooms) {
      return;
    }
    setSelectedSectionAddTargetIds((current) => toggleSelection(current, targetId));
    setSectionActionError(null);
  };

  const showSectionListPane = () => {
    setSectionEditorPane('list');
    setSectionActionError(null);
  };

  const showSectionAddPane = () => {
    setSectionEditorPane('add');
    setSectionDeviceSearch('');
    setSelectedSectionAddTargetIds({});
    setSectionActionError(null);
  };

  // The room picked last time stays picked; otherwise the first other room.
  const showSectionMovePane = (defaultMoveAreaId: string) => {
    setSectionEditorPane('move');
    setSectionMoveTargetAreaId((current) => current || defaultMoveAreaId);
    setSectionActionError(null);
  };

  const clearSectionAddSelection = () => {
    setSelectedSectionAddTargetIds({});
    setSectionActionError(null);
  };

  const chooseSectionMoveTarget = (areaId: string) => {
    setSectionMoveTargetAreaId(areaId);
    setSectionActionError(null);
  };

  return {
    editingRoomSection,
    setEditingRoomSection,
    sectionEditorPane,
    setSectionEditorPane,
    isSectionTargetSelectionMode,
    setIsSectionTargetSelectionMode,
    selectedSectionTargetIds,
    setSelectedSectionTargetIds,
    selectedSectionAddTargetIds,
    setSelectedSectionAddTargetIds,
    sectionDeviceSearch,
    setSectionDeviceSearch,
    sectionMoveTargetAreaId,
    setSectionMoveTargetAreaId,
    sectionActionBusy,
    setSectionActionBusy,
    sectionActionError,
    setSectionActionError,
    canOpenActiveHaRoomSection,
    canEditActiveHaRoom,
    openSectionEditor,
    closeSectionEditor,
    enterSectionSelectionMode,
    cancelSectionTargetSelection,
    toggleSectionTargetSelection,
    toggleSectionAddTargetSelection,
    showSectionListPane,
    showSectionAddPane,
    showSectionMovePane,
    clearSectionAddSelection,
    chooseSectionMoveTarget,
  };
}

export type SectionEditorState = ReturnType<typeof useSectionEditorState>;
