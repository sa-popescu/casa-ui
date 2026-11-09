/**
 * The Media page's header: its title, and the Activity button for phones.
 */
import { PageActivityButton } from '../../../compact/shell/ShellActivity';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';

export function MediaPageHeader() {
  const { t } = useI18n();
  // The header scrolls away with the page instead of pinning and shrinking.
  const isHeaderCompact = false;
  return (
    <header
      data-testid="media-page-header"
      data-compact={isHeaderCompact ? 'true' : 'false'}
      className={cn('media-page-header w-full', isHeaderCompact && 'media-page-header-compact')}
    >
      <div className="media-page-header-surface flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="media-page-title dashboard-page-title truncate pl-1 sm:pl-0">
            {t('media.page.title')}
          </h1>
        </div>
        {/* Activity, one tap away on phones. */}
        <PageActivityButton />
      </div>
    </header>
  );
}
