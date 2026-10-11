import { useI18n } from '../../i18n/I18nProvider';
import { LIBRARY_ROUTE, MEDIA_ROUTE, PODCASTS_ROUTE, RADIO_ROUTE } from './mediaTabRoute';
import './mediaTabs.css';

type MediaTabsProps = {
  current: 'now' | 'library' | 'radio' | 'podcasts';
  onNavigate?: (route: string) => void;
};

/**
 * The four views of the Media page: what plays now, the music library, the
 * radio stations and the podcasts. They are routes (/media, /media?tab=library,
 * /media?tab=radio and /media?tab=podcasts), so these are links in a
 * navigation, the current one marked, not a tab list over one panel.
 */
export function MediaTabs({ current, onNavigate }: MediaTabsProps) {
  const { t } = useI18n();
  if (!onNavigate) return null;
  const tabs = [
    { id: 'now' as const, label: t('music.tabs.now'), route: MEDIA_ROUTE },
    { id: 'library' as const, label: t('music.tabs.library'), route: LIBRARY_ROUTE },
    { id: 'radio' as const, label: t('music.tabs.radio'), route: RADIO_ROUTE },
    { id: 'podcasts' as const, label: t('music.tabs.podcasts'), route: PODCASTS_ROUTE },
  ];
  return (
    <nav className="cx-media-tabs" aria-label={t('music.tabs.label')}>
      <div className="cx-segmented">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="cx-segmented__option"
            aria-current={tab.id === current ? 'page' : undefined}
            data-selected={tab.id === current ? '' : undefined}
            onClick={() => {
              if (tab.id !== current) onNavigate(tab.route);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
