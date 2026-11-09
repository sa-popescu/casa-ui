/**
 * The whole Media page when Home Assistant reports no media player at all.
 */
import { Music2 } from 'lucide-react';
import { MediaTabs } from '../../../compact/media/MediaTabs';
import { useI18n } from '../../../i18n/I18nProvider';

export function MediaEmptyPage({ onNavigate }: { onNavigate?: (route: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="media-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] flex-col items-center justify-center gap-4 px-4">
        {/* The library stays one tap away with no player in sight. */}
        <MediaTabs current="now" onNavigate={onNavigate} />
        <section className="media-surface flex w-full max-w-xl flex-col items-center px-6 py-10 text-center sm:px-10 sm:py-12">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Music2 size={24} />
          </span>
          <h1 className="dashboard-page-title mt-4 font-semibold tracking-tight text-[color:var(--ui-text-primary)]">
            {t('media.empty.title')}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
            {t('media.empty.description')}
          </p>
        </section>
      </div>
    </div>
  );
}
