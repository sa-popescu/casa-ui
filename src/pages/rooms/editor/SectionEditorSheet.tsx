// The sheet a section's pencil opens, for a user who manages rooms: the
// section's devices, or the pane to add devices or move the selected ones.
import React from 'react';
import { Layers } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomCatalog } from '../useRoomCatalog';
import { SectionAddPane } from './SectionAddPane';
import type { SectionEditorController } from './sectionEditorController';
import { SectionListPane } from './SectionListPane';
import { SectionMovePane } from './SectionMovePane';

export function SectionEditorSheet({
  canManageRooms,
  controller,
  roomTitle,
  catalog,
  activeRoomId,
  lockoutEditor,
}: {
  canManageRooms: boolean;
  controller: SectionEditorController;
  roomTitle: string;
  catalog: RoomCatalog;
  activeRoomId: string | undefined;
  lockoutEditor: React.ReactNode;
}) {
  const rt = useRoomsTranslations();
  const { editor, targets } = controller;
  const { effectiveHaAreas: areas, areaById } = catalog;
  if (!canManageRooms || !editor.editingRoomSection) {
    return null;
  }
  const deviceCount = targets.sectionEditTargets.length;
  return (
    <DetailSheet
      open
      onClose={editor.closeSectionEditor}
      title={editor.editingRoomSection.label}
      subtitle={`${roomTitle} · ${rt(deviceCount === 1 ? 'deviceCountOne' : 'deviceCountMany', { count: deviceCount })}`}
      icon={Layers}
      closeLabel={rt('close')}
    >
      {editor.sectionEditorPane === 'add'
        ? <SectionAddPane controller={controller} areaById={areaById} />
        : editor.sectionEditorPane === 'move'
          ? <SectionMovePane controller={controller} areas={areas} activeRoomId={activeRoomId} />
          : <SectionListPane controller={controller} areas={areas} activeRoomId={activeRoomId} lockoutEditor={lockoutEditor} />}
    </DetailSheet>
  );
}
