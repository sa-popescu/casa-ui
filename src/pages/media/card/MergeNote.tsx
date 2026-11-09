/**
 * The note on a card that holds several entities, saying what proved they
 * are one player.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

/** The provenance line on a merged card, so the fold is never a surprise. */
export function MergeNote({ group }: { group: MediaSurfaceGroup }) {
  const { t } = useI18n();
  // A Music Assistant player and the player it plays through are one speaker
  // by design; there is nothing to explain.
  if (group.mergeEvidence === 'single' || group.mergeEvidence === 'driver') {
    return null;
  }
  const count = Math.max(group.integrations.length, group.entityIds.length);
  return (
    <p className="text-[11px] font-medium text-[color:var(--ui-text-tertiary)]">
      {group.mergeEvidence === 'device'
        ? t('media.card.mergedDevice', { count })
        : t('media.card.mergedConnection', { count })}
      {group.integrations.length > 0 ? ` · ${group.integrations.join(', ')}` : ''}
    </p>
  );
}
