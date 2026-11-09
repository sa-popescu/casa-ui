/**
 * The "Now playing" card when the house has players but none of them answers.
 */
import { useI18n } from '../../../i18n/I18nProvider';

export function NoPlayerAnswering() {
  const { t } = useI18n();
  return (
    <div className="media-surface flex flex-col gap-1 p-4">
      <h3 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
        {t('media.nowPlaying.emptyTitle')}
      </h3>
      <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
        {t('media.player.noneAnswering')}
      </p>
    </div>
  );
}
