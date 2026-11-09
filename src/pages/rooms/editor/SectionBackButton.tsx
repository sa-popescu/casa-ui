// "Back to <section>" at the top of the add and move panes.
import { ChevronLeft } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';

export function SectionBackButton({
  sectionLabel,
  onBack,
  disabled,
}: {
  sectionLabel: string;
  onBack: () => void;
  disabled: boolean;
}) {
  const rt = useRoomsTranslations();
  return (
    <button
      type="button"
      className="cx-link-button cx-rooms-back"
      onClick={onBack}
      disabled={disabled}
    >
      <ChevronLeft size={16} aria-hidden="true" />
      {rt('backTo', { section: sectionLabel })}
    </button>
  );
}
