// The note in place of the controls while a device is away: for how long.
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import { formatSpan } from '../../equipment/screens/screenModel';
import { useNow } from './useNow';

export function OfflineNote({ device }: { device: DeviceInfo }) {
  const { t } = useI18n();
  const now = useNow();
  return (
    <div className="cx-eq-confirm mb-6" role="status" data-testid="device-offline">
      <span>
        <strong className="block">
          {device.seenAt
            ? t('equipment.screen.offlineFor', { span: formatSpan(now - device.seenAt, t) })
            : t('equipment.screens.notSinceStart')}
        </strong>
        {t('equipment.screen.offlineHint')}
      </span>
    </div>
  );
}
