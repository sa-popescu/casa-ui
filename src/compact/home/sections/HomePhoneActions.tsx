// The buttons in Home's header on a phone: the baby monitor, the search, the
// Activity bell and the profile.
import type { RefObject } from 'react';
import { Search, Video } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { CompactAvatar } from '../../shell/CompactNavigation';
import { ActivityBellButton } from '../../shell/ShellActivity';
import type { CompactHomeProps } from '../compactHomeTypes';

type HomePhoneActionsProps = Pick<CompactHomeProps, 'onOpenBaby' | 'activityBadge' | 'onOpenActivity' | 'user'> & {
  searchButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenSearch: () => void;
};

export function HomePhoneActions({ onOpenBaby, activityBadge, onOpenActivity, user, searchButtonRef, onOpenSearch }: HomePhoneActionsProps) {
  const { t } = useI18n();
  return (
    <div className="cx-page__actions">
      {onOpenBaby ? (
        <button type="button" className="cx-header-button cx-header-button--baby" onClick={onOpenBaby} aria-label={t('compact.nav.babyLive')}>
          <Video size={18} aria-hidden="true" />
          <span className="cx-header-button__text">{t('babyMonitor.title')}</span>
        </button>
      ) : null}
      <button
        ref={searchButtonRef}
        type="button"
        className="cx-header-button"
        data-icon-only
        onClick={onOpenSearch}
        aria-label={t('compact.search.open')}
        aria-haspopup="dialog"
      >
        <Search size={18} aria-hidden="true" />
      </button>
      <ActivityBellButton count={activityBadge} onOpen={onOpenActivity} />
      <button type="button" className="cx-header-button" data-icon-only onClick={user.onOpen} aria-label={t('navigation.profile.open')} style={{ borderRadius: 999 }}>
        <CompactAvatar name={user.name} avatarUrl={user.avatarUrl} />
      </button>
    </div>
  );
}
