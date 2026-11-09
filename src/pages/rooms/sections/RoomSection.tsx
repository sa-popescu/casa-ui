// One section of the room by its id: the sensors as a strip of rows, every
// other section as tiles.
import type { EditableRoomSection } from '../editor/useSectionEditorState';
import type { SectionEditorPane } from '../sectionDeviceTargetsModel';
import { RoomSensorSection } from './RoomSensorSection';
import { RoomTileSection } from './RoomTileSection';
import type { RoomSections } from './useRoomSections';
import type { RoomTileControls } from './useRoomTiles';

export function RoomSection({
  sectionId,
  sections,
  canEdit,
  onEdit,
  tileControls,
  sensorLimit,
  onOpenEntity,
}: {
  sectionId: string;
  sections: RoomSections;
  canEdit: boolean;
  onEdit: (section: EditableRoomSection, pane?: SectionEditorPane) => void;
  tileControls: RoomTileControls;
  sensorLimit: number;
  onOpenEntity: ((entityId: string) => void) | undefined;
}) {
  const isExpanded = Boolean(sections.expandedSectionIds[sectionId]);
  const onToggleExpanded = () => sections.toggleSectionExpanded(sectionId);
  if (sectionId === 'sensors') {
    return (
      <RoomSensorSection
        section={sections.sensorSection}
        limit={sensorLimit}
        isExpanded={isExpanded}
        onToggleExpanded={onToggleExpanded}
        canEdit={canEdit}
        onEdit={onEdit}
        onOpenEntity={onOpenEntity}
      />
    );
  }
  return (
    <RoomTileSection
      section={sections.roomSections.get(sectionId)}
      isExpanded={isExpanded}
      onToggleExpanded={onToggleExpanded}
      canEdit={canEdit}
      onEdit={onEdit}
      tileControls={tileControls}
    />
  );
}
