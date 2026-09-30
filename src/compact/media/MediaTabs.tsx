import { useI18n } from '../../i18n/I18nProvider';
import { LIBRARY_ROUTE, MEDIA_ROUTE } from './mediaTabRoute';
import './mediaTabs.css';

type MediaTabsProps = {
  current: 'now' | 'library';
  onNavigate?: (route: string) => void;
};

/**
 * The two views of the Media page: what plays now, and the music library.
 * They are routes (/media and /media?tab=library), so these are links in a
 * navigation, the current one marked, not a tab list over one panel.
 */
export function MediaTabs({ current, onNavigate }: MediaTabsProps) {
  const { t } = useI18n();
  if (!onNavigate) return null;
  const tabs = [
    { id: 'now' as const, label: t('music.tabs.now'), route: MEDIA_ROUTE },
    { id: 'library' as const, label: t('music.tabs.library'), route: LIBRARY_ROUTE },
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
