/**
 * The line above what plays that says where it sounds: the player, and its room.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

export function PlaysOnLine({ group, isThisDevice }: { group: MediaSurfaceGroup; isThisDevice: boolean }) {
  const { t } = useI18n();
  return (
    <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
      <span className="font-medium text-[color:var(--ui-text-secondary)]">{t('media.playsOn')} </span>
      {isThisDevice ? t('devices.thisDevice') : group.name}
      {group.areaName ? (
        <span className="font-medium text-[color:var(--ui-text-secondary)]">{` · ${group.areaName}`}</span>
      ) : null}
    </p>
  );
}
