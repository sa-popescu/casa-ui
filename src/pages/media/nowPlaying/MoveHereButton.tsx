/**
 * The chip that brings here, by name, what plays on another Music Assistant
 * player.
 */
import { ArrowRightLeft } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

export function MoveHereButton({
  source,
  isThisDevice,
  disabled,
  onMove,
}: {
  /** The player whose music would come here. */
  source: MediaSurfaceGroup;
  isThisDevice: boolean;
  disabled: boolean;
  onMove: () => void;
}) {
  const { t } = useI18n();
  return (
    <button type="button" className="cx-radio-chip" disabled={disabled} onClick={onMove}>
      <ArrowRightLeft size={15} aria-hidden="true" />
      {t('media.transfer.here', { name: isThisDevice ? t('devices.thisDevice') : source.name })}
    </button>
  );
}
