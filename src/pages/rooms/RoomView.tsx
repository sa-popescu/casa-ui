// The room shown: its header, the panels of its readings and appliances right
// under it, and its sections, laid out for the screen's width.
import type { GridEngineBreakpoint } from '../../components/dashboard/dashboardBreakpointConfig';
import { RoomDevicePanels } from '../../compact/rooms/RoomDevicePanels';
import type { HaEntityStateMap } from '../../types/ha';
import type { SectionEditorState } from './editor/useSectionEditorState';
import { getEntityFriendlyName } from './entityLabelModel';
import { RoomsHeader } from './header/RoomsHeader';
import {
  isMobileRoomsBreakpoint,
  isWideRoomsBreakpoint,
  resolveMobileSectionOrder,
  resolveRoomSensorStripLimit,
} from './roomsLayoutModel';
import type { RoomsDashboardProps } from './roomsTypes';
import { RoomSection } from './sections/RoomSection';
import { RoomSectionsLayout } from './sections/RoomSectionsLayout';
import type { RoomPropertyScope } from './useRoomPropertyScope';
import type { RoomSelection } from './useRoomSelection';
import type { RoomTitleScroller } from './useRoomTitleScroller';
import type { RoomViewModel } from './useRoomView';

export function RoomView({
  view,
  breakpoint,
  selection,
  scope,
  titleScroller,
  editor,
  haStates,
  haConnected,
  isEditMode,
  onOpenEntity,
  onOpenFloors,
  onManageProperties,
}: {
  view: RoomViewModel;
  breakpoint: GridEngineBreakpoint;
  selection: RoomSelection;
  scope: RoomPropertyScope;
  titleScroller: RoomTitleScroller;
  // Opens a section's editor from its pencil.
  editor: SectionEditorState;
  haStates: HaEntityStateMap;
  haConnected: boolean;
  isEditMode: boolean;
  onOpenEntity: RoomsDashboardProps['onOpenEntity'];
  onOpenFloors: () => void;
  // Offered to a user who manages rooms.
  onManageProperties?: () => void;
}) {
  const { panels, summary, sections, tileControls } = view;
  const isMobile = isMobileRoomsBreakpoint(breakpoint);
  const renderSection = (sectionId: string) => (
    <RoomSection
      key={sectionId}
      sectionId={sectionId}
      sections={sections}
      canEdit={editor.canOpenActiveHaRoomSection}
      onEdit={editor.openSectionEditor}
      tileControls={tileControls}
      sensorLimit={resolveRoomSensorStripLimit(breakpoint)}
      onOpenEntity={onOpenEntity}
    />
  );
  // What the room measures and its appliances, right under the header.
  const roomPanels = panels.hasRoomPanels ? (
    <RoomDevicePanels
      entityIds={panels.roomPanelEntityIds}
      appliances={panels.roomActionAppliances}
      ambient={panels.roomAmbientSensors}
      states={haStates}
      nameOf={(entityId) => getEntityFriendlyName(entityId, haStates[entityId])}
      onOpen={onOpenEntity}
      disabled={isEditMode || !haConnected}
    />
  ) : null;

  return (
    <RoomSectionsLayout
      isMobile={isMobile}
      isWide={isWideRoomsBreakpoint(breakpoint)}
      header={
        <RoomsHeader
          isMobile={isMobile}
          selection={selection}
          scope={scope}
          titleScroller={titleScroller}
          ambientSubtitle={summary.roomAmbientSubtitle}
          statusChips={summary.roomStatusChips}
          onOpenFloors={onOpenFloors}
          onManageProperties={onManageProperties}
        />
      }
      panels={roomPanels}
      panelsInColumn={panels.roomPanelsInColumn}
      mobileSectionOrder={resolveMobileSectionOrder(summary.isSecurityAlert, summary.isAnyMediaActive)}
      hasSectionContent={sections.hasSectionContent}
      isSectionWorthShowing={sections.isSectionWorthShowing}
      renderSection={renderSection}
    />
  );
}
