// The sensors section: read-only numbers, drawn as a strip of rows rather than
// tiles. A row opens the sensor's detail the way a tile's body does.
import { SectionHeader } from '../../../components/compact';
import { RoomSensorStrip } from '../../../components/rooms/RoomSensorStrip';
import { useI18n } from '../../../i18n/I18nProvider';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { formatSectionMeta, type RoomSensorSectionView } from '../roomSectionsModel';
import type { SectionEditorPane } from '../sectionDeviceTargetsModel';
import { SectionEditButton } from './SectionEditButton';
import { SectionEmptyState } from './SectionEmptyState';
import { SectionMoreButton } from './SectionMoreButton';

export function RoomSensorSection({
  section,
  limit,
  isExpanded,
  onToggleExpanded,
  canEdit,
  onEdit,
  onOpenEntity,
}: {
  section: RoomSensorSectionView;
  // How many rows show before the strip offers the rest.
  limit: number;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  canEdit: boolean;
  onEdit: (section: RoomSensorSectionView, pane?: SectionEditorPane) => void;
  onOpenEntity: ((entityId: string) => void) | undefined;
}) {
  const rt = useRoomsTranslations();
  const { formatNumber } = useI18n();
  const shownItems = isExpanded ? section.items : section.items.slice(0, limit);
  return (
    <section
      data-room-section="sensors"
      data-room-section-density="strip"
      aria-labelledby="rooms-section-sensors"
      className="rooms-surface cx-rooms-section"
    >
      <SectionHeader
        id="rooms-section-sensors"
        title={section.label}
        meta={formatSectionMeta(rt, formatNumber, section.items.length, section.unavailableCount, shownItems.length)}
        action={canEdit ? <SectionEditButton label={section.label} onEdit={() => onEdit(section)} /> : undefined}
      />
      {section.items.length > 0 ? (
        <>
          <RoomSensorStrip
            items={shownItems}
            rt={rt}
            onOpen={(entityId) => onOpenEntity?.(entityId)}
            formatNumber={(value) => formatNumber(value, { maximumFractionDigits: 1 })}
          />
          <SectionMoreButton
            total={section.items.length}
            limit={limit}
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
