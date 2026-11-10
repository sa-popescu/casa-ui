// One device in the Devices list: icon, name, status and a line of telemetry.

import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceHealthSnapshot } from '../deviceHealthModel';
import { translatedStatusLabel } from './deviceHealthText';
import { deviceIcon } from './deviceIcon';
import { STATUS_META } from './deviceStatusMeta';

export function DeviceRow({
  device,
  onOpen,
}: {
  device: DeviceHealthSnapshot;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const Icon = deviceIcon(device);
  const status = STATUS_META[device.status];
  const statusLabel = translatedStatusLabel(device.status, t);
  const secondaryTelemetry = [
    device.batteryLevel !== undefined ? `${t('settings.devices.battery')} ${device.batteryLevel}%` : '',
    device.connectionState === 'online'
      ? t('settings.devices.connected')
      : device.connectionState === 'offline'
        ? t('settings.devices.disconnected')
        : '',
    device.updateAvailable ? t('settings.devices.firmwareAvailable') : '',
  ].filter(Boolean);

  return (
    <li className="border-t border-[color:var(--ui-separator)] first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        className="group flex min-h-[5.35rem] w-full min-w-0 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] sm:px-5"
      >
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
          <Icon size={19} aria-hidden />
          <span
            className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[color:var(--ui-surface-solid)] ${status.dotClassName}`}
            aria-hidden
          />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <strong className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
              {device.name}
            </strong>
            <span
              className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold sm:inline-flex ${status.className}`}
            >
              {statusLabel}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
            {[device.areaName, device.manufacturer, device.model].filter(Boolean).join(' · ') ||
              `${device.entityCount} ${t('settings.devices.entity')}`}
          </span>
          <span className="mt-1 block truncate text-[10px] font-medium text-[color:var(--ui-text-tertiary)]">
            {secondaryTelemetry.join(' · ') ||
              `${device.entityCount} ${device.entityCount === 1 ? t('settings.devices.entityLinked') : t('settings.devices.entitiesLinked')}`}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-2">
          <span
            className={`rounded-full px-2 py-1 text-[10px] font-semibold sm:hidden ${status.className}`}
          >
            {statusLabel}
          </span>
          <ChevronRight
            size={17}
            aria-hidden
            className="text-[color:var(--ui-text-tertiary)] transition-transform group-hover:translate-x-0.5"
          />
        </span>
      </button>
    </li>
  );
}
