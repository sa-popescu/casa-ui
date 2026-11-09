// A section of the room drawn as tiles: its header with the count and the
// edit button, the first tiles and the way to the rest, or what it says when
// it has none to show.
import { SectionHeader, TileGrid } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { ROOM_TILE_PREVIEW_LIMIT } from '../roomsLayoutModel';
import { formatSectionMeta, type RoomSectionView } from '../roomSectionsModel';
import type { SectionEditorPane } from '../sectionDeviceTargetsModel';
import { RoomTile } from './RoomTile';
import { SectionEditButton } from './SectionEditButton';
import { SectionEmptyState } from './SectionEmptyState';
import { SectionMoreButton } from './SectionMoreButton';
import type { RoomTileControls } from './useRoomTiles';

export function RoomTileSection({
  section,
  isExpanded,
  onToggleExpanded,
  canEdit,
  onEdit,
  tileControls,
}: {
  section: RoomSectionView | undefined;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  canEdit: boolean;
  onEdit: (section: RoomSectionView, pane?: SectionEditorPane) => void;
  tileControls: RoomTileControls;
}) {
  const rt = useRoomsTranslations();
  const { formatNumber } = useI18n();
  if (!section) return null;
  const headingId = `rooms-section-${section.id}`;
  const shownTiles = isExpanded ? section.tiles : section.tiles.slice(0, ROOM_TILE_PREVIEW_LIMIT);
  return (
    <section
      data-room-section={section.id}
      aria-labelledby={headingId}
      className="rooms-surface cx-rooms-section"
    >
      <SectionHeader
        id={headingId}
        title={section.label}
        meta={formatSectionMeta(rt, formatNumber, section.tiles.length, section.unavailableCount)}
        action={canEdit ? <SectionEditButton label={section.label} onEdit={() => onEdit(section)} /> : undefined}
      />
      {section.tiles.length > 0 ? (
        <>
          <TileGrid label={section.label}>
            {shownTiles.map((tile) => (
              <RoomTile key={tile.widget.id} tile={tile} controls={tileControls} />
            ))}
          </TileGrid>
          <SectionMoreButton
            total={section.tiles.length}
            limit={ROOM_TILE_PREVIEW_LIMIT}
            isExpanded={isExpanded}
            onToggle={onToggleExpanded}
          />
        </>
      ) : (
        <SectionEmptyState section={section} onAddDevices={canEdit ? () => onEdit(section, 'add') : undefined} />
      )}
    </section>
  );
}
