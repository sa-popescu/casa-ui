/**
 * The small line of what else a player reported: album, channel, playlist,
 * app and source.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

export function MetadataLine({ group }: { group: MediaSurfaceGroup }) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const details: string[] = [];
  if (metadata.albumName) details.push(`${t('media.card.album')}: ${metadata.albumName}`);
  if (metadata.channel) details.push(`${t('media.card.channel')}: ${metadata.channel}`);
  if (metadata.playlist) details.push(`${t('media.card.playlist')}: ${metadata.playlist}`);
  if (metadata.appName) details.push(`${t('media.card.app')}: ${metadata.appName}`);
  if (!metadata.source && group.targets.source) {
    details.push(t('media.card.sourceMissing'));
  } else if (metadata.source) {
    details.push(`${t('media.control.source')}: ${metadata.source}`);
  }

  if (details.length === 0) {
    return null;
  }

  return (
    <p className="truncate text-xs font-medium text-[color:var(--ui-text-tertiary)]">
      {details.join(' · ')}
    </p>
  );
}
