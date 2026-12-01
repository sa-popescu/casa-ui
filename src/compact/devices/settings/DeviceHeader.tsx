// The top of a device's page: its name, where it is and what it says about
// itself, its battery, and the message and reload buttons.
import { RotateCw, Send, Settings2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import { formatSpan } from '../../equipment/screens/screenModel';
import { DeviceBattery, OnlineDot, SURFACE_CLASS, useDeviceSummary } from '../deviceSettingsUi';
import { useNow } from './useNow';

export function DeviceHeader({
  device,
  areaName,
  connectedSince,
  isThis,
  onMessage,
  onReload,
  onOpenThisDevice,
}: {
  device: DeviceInfo;
  areaName: string | null;
  connectedSince: number | null;
  isThis: boolean;
  onMessage: () => void;
  onReload: () => void;
  onOpenThisDevice: () => void;
}) {
  const { t } = useI18n();
  const summary = useDeviceSummary(device);
  const now = useNow();
  const where = [areaName, connectedSince && device.online ? t('equipment.screens.connectedFor', { span: formatSpan(now - connectedSince, t) }) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={`${SURFACE_CLASS} mb-6`}>
      {/* The name and what the device says take the whole width; the buttons
          go under them on a phone and beside them where there is room. */}
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <OnlineDot online={device.online} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-semibold text-[color:var(--ui-text-primary)]">{device.name}</span>
            {where ? <span className="block text-xs text-[color:var(--ui-text-secondary)]">{where}</span> : null}
            <span className="block text-xs text-[color:var(--ui-text-secondary)]" data-testid="device-summary">{summary}</span>
          </span>
          <DeviceBattery device={device} />
        </div>
        {isThis ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-button" onClick={onOpenThisDevice}>
              <Settings2 size={15} aria-hidden="true" />
              {t('equipment.screens.thisSettings')}
            </button>
          </div>
        ) : device.online ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-button" onClick={onMessage} data-testid="device-message">
              <Send size={15} aria-hidden="true" />
              {t('equipment.screens.message')}
            </button>
            <button type="button" className="ui-button" onClick={onReload}>
              <RotateCw size={15} aria-hidden="true" />
              {t('equipment.screens.reload')}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
