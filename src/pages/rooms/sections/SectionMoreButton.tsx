// "Show all" under a section that holds more than it shows, and "Show fewer"
// once it is open. Nothing when everything fits.
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';

export function SectionMoreButton({
  total,
  limit,
  isExpanded,
  onToggle,
}: {
  total: number;
  limit: number;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const rt = useRoomsTranslations();
  if (total <= limit) return null;
  return (
    <button
      type="button"
      className="cx-link-button cx-rooms-more"
      aria-expanded={isExpanded}
      onClick={onToggle}
    >
      {isExpanded ? rt('showFewer') : rt('showAllCount', { count: total })}
    </button>
  );
}
