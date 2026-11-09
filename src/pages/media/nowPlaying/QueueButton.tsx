/**
 * The full player's button that opens the queue of a Music Assistant player.
 */
import { ListMusic } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

export function QueueButton({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="cx-player__icon-button"
      aria-label={t('music.queue.open')}
      title={t('music.queue.open')}
      onClick={onOpen}
    >
      <ListMusic size={20} aria-hidden="true" />
    </button>
  );
}
