// A section with nothing on screen says which of three things is true: its
// devices are unavailable, the owner hid them, or the room has none.
import { Plus } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomSectionSummary } from '../roomSectionsModel';

export function SectionEmptyState({
  section,
  onAddDevices,
}: {
  section: RoomSectionSummary;
  // Offered when the user may edit the room.
  onAddDevices?: () => void;
}) {
  const rt = useRoomsTranslations();
  if (section.unavailableCount > 0 && section.hiddenCount === 0) {
    return <p className="cx-rooms-note">{rt('sectionUnavailableDescription')}</p>;
  }
  if (section.hiddenCount > 0) {
    return (
      <p className="cx-rooms-note">
        {rt(section.hiddenCount === 1 ? 'hiddenDeviceOne' : 'hiddenDeviceMany', { count: section.hiddenCount })}
      </p>
    );
  }
  return (
    <div className="cx-rooms-empty">
      <p className="cx-rooms-empty__text">
        <span className="cx-rooms-empty__title">{section.emptyTitle}</span>
        {section.emptyDescription}
      </p>
      {onAddDevices ? (
        <button type="button" className="cx-header-button" onClick={onAddDevices}>
          <Plus size={16} aria-hidden="true" />
          {rt('addDevices')}
        </button>
      ) : null}
    </div>
  );
}
