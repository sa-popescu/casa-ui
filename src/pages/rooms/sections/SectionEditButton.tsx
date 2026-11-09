// The pencil in a section's header that opens the section editor.
import { Pencil } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';

export function SectionEditButton({ label, onEdit }: { label: string; onEdit: () => void }) {
  const rt = useRoomsTranslations();
  return (
    <button
      type="button"
      className="cx-rooms-icon-button"
      onClick={onEdit}
      aria-label={rt('editSection', { section: label })}
      title={rt('editSection', { section: label })}
    >
      <Pencil size={16} aria-hidden="true" />
    </button>
  );
}
