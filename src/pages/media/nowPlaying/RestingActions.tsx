/**
 * What to do with a player at rest: play again what was played last, or go
 * to the library or to the Radio page.
 */
import { History, Music2, Radio } from 'lucide-react';
import { LIBRARY_ROUTE, RADIO_ROUTE } from '../../../compact/media/mediaTabRoute';
import { useI18n } from '../../../i18n/I18nProvider';

export function RestingActions({
  disabled,
  onNavigate,
  onPlayRecent,
}: {
  disabled: boolean;
  onNavigate: (route: string) => void;
  /** Plays the recent tracks again, for a Music Assistant player. */
  onPlayRecent?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="cx-radio__targets mt-1 justify-center-safe">
      {onPlayRecent ? (
        <button type="button" className="cx-radio-chip" disabled={disabled} onClick={onPlayRecent}>
          <History size={15} aria-hidden="true" />
          {t('media.player.playRecent')}
        </button>
      ) : null}
      <button type="button" className="cx-radio-chip" onClick={() => onNavigate(LIBRARY_ROUTE)}>
        <Music2 size={15} aria-hidden="true" />
        {t('media.player.openLibrary')}
      </button>
      <button type="button" className="cx-radio-chip" onClick={() => onNavigate(RADIO_ROUTE)}>
        <Radio size={15} aria-hidden="true" />
        {t('media.player.openRadio')}
      </button>
    </div>
  );
}
