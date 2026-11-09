// The room's header, panels and sections, laid out for the screen: one column
// on a phone, with the sections that show something first, and the grid of
// columns on a wider screen (see getRoomsGridStructure).
import React from 'react';
import { getRoomsGridColumnStyle, getRoomsGridStructure, type RoomsGridColumn } from '../roomsLayoutModel';

export function RoomSectionsLayout({
  isMobile,
  isWide,
  header,
  panels,
  panelsInColumn,
  mobileSectionOrder,
  hasSectionContent,
  isSectionWorthShowing,
  renderSection,
}: {
  isMobile: boolean;
  isWide: boolean;
  header: React.ReactNode;
  // The room's readings and appliances, or null when it has none.
  panels: React.ReactNode;
  // The panels fill one column only and take the first one.
  panelsInColumn: boolean;
  mobileSectionOrder: string[];
  hasSectionContent: (sectionId: string) => boolean;
  isSectionWorthShowing: (sectionId: string) => boolean;
  renderSection: (sectionId: string) => React.ReactNode;
}) {
  // The first column, which the panels above may have emptied.
  const hasComfortColumn = panelsInColumn || ['clima', 'accessories'].some(isSectionWorthShowing);
  const hasRoomPanelsRow = Boolean(panels) && !panelsInColumn;
  const roomsGridStyle = React.useMemo(
    () => getRoomsGridStructure(isWide, hasRoomPanelsRow, hasComfortColumn),
    [hasComfortColumn, hasRoomPanelsRow, isWide],
  );

  const renderColumn = (area: RoomsGridColumn, sectionIds: string[], lead?: React.ReactNode) => (
    <div className="rooms-grid-column" style={getRoomsGridColumnStyle(area)}>
      {lead}
      {sectionIds.filter(isSectionWorthShowing).map(renderSection)}
    </div>
  );

  if (isMobile) {
    const mobileSections = mobileSectionOrder.filter(isSectionWorthShowing);
    return (
      <main className="relative z-10 flex min-w-0 max-w-full flex-col gap-4">
        {header}
        {panels}
        {mobileSections.filter(hasSectionContent).map(renderSection)}
        {mobileSections.filter((sectionId) => !hasSectionContent(sectionId)).map(renderSection)}
      </main>
    );
  }
  return (
    <main className="relative z-10 min-w-0 max-w-full" style={roomsGridStyle}>
      {header}
      {panels && hasRoomPanelsRow ? <div style={{ gridArea: 'panels', minWidth: 0 }}>{panels}</div> : null}
      {hasComfortColumn
        ? renderColumn('col_a', ['clima', 'accessories'], panelsInColumn ? panels : null)
        : null}
      {renderColumn('col_b', ['sensors', 'lights', 'switches'])}
      {renderColumn('col_c', ['security', 'media'])}
    </main>
  );
}
