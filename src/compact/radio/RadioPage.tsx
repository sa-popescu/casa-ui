import { useI18n } from '../../i18n/I18nProvider';
import { MediaTabs } from '../media/MediaTabs';
import { PageActivityButton } from '../shell/ShellActivity';
import { RadioMiniPlayer } from './RadioMiniPlayer';
import { useRadioPlayer } from './RadioPlayerContext';
import { RadioSection } from './RadioSection';

/**
 * The Radio tab of Media (/media?tab=radio): what plays now with its volume,
 * favourite and sleep timer at the top, then where to play, a search and
 * every station, favourites first. The floating mini player is left out here,
 * since the page shows the same controls inline.
 */
export default function RadioPage({ onNavigate }: { onNavigate?: (route: string) => void }) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const count = radio?.stations.length ?? 0;

  return (
    <div className="cx-page cx-radio-page" data-testid="radio-page">
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('media.page.title')}</h1>
          {count > 0 ? <span className="cx-page__subtitle">{t('compact.radio.count', { count })}</span> : null}
        </div>
        <PageActivityButton />
      </header>
      <MediaTabs current="radio" onNavigate={onNavigate} />
      <RadioMiniPlayer inline />
      <RadioSection titled={false} />
    </div>
  );
}
