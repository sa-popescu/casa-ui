/**
 * The notice the Media page shows while Home Assistant is not connected.
 */
import { useI18n } from '../../../i18n/I18nProvider';

export function MediaOfflineNotice() {
  const { t } = useI18n();
  return (
    <section className="media-surface mt-4 flex flex-col gap-1 p-4">
      <h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
        {t('media.offline.title')}
      </h2>
      <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
        {t('media.offline.description')}
      </p>
    </section>
  );
}
