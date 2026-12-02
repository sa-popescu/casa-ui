// The page of one device: its status, telemetry, what needs attention and
// the entities it has.

import { useMemo } from 'react';
import {
  BatteryMedium,
  Box,
  CircleAlert,
  Clock3,
  DownloadCloud,
  Radio,
  Signal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { DeviceTelemetryStrip, type DeviceTelemetryStripItem } from './DeviceTelemetryStrip';
import { useHomeAttentionPreferences } from '../homeAttention/homeAttentionPreferences';
import type { DeviceHealthSnapshot } from './deviceHealthModel';
import { formatLastUpdate, translatedIssue, translatedStatusLabel } from './devices/deviceHealthText';
import { deviceIcon } from './devices/deviceIcon';
import { STATUS_META } from './devices/deviceStatusMeta';
import {
  DeviceEntityNames,
  DeviceIssueFeedback,
  OrphanedEntityActions,
  UnavailableEntityActions,
  useDeviceIssueActions,
  type DeviceIssueHouse,
} from './devices/DeviceIssueActions';

export function SettingsDeviceDetail({
  device,
  house,
  onOpenUpdates,
}: {
  device: DeviceHealthSnapshot;
  /** Home Assistant, to act on the issues; without it they are only described. */
  house?: DeviceIssueHouse;
  onOpenUpdates: () => void;
}) {
  const { locale, t } = useI18n();
  const issueActions = useDeviceIssueActions(house);
  // The battery is coloured by the household's own warning level, as on the
  // list and in Activity: a warning at it, an alarm at half of it.
  const { preferences } = useHomeAttentionPreferences();
  const batteryWarning = preferences.batteryWarningThreshold;
  const Icon = deviceIcon(device);
  const status = STATUS_META[device.status];
  const statusLabel = translatedStatusLabel(device.status, t);
  const StatusIcon = status.icon;
  const telemetry = useMemo<DeviceTelemetryStripItem[]>(() => {
    const items: DeviceTelemetryStripItem[] = [];
    if (device.batteryLevel !== undefined) {
      items.push({
        id: 'battery',
        icon: <BatteryMedium size={14} />,
        label: t('settings.devices.battery'),
        value: `${device.batteryLevel}%`,
        tone:
          device.batteryLevel <= batteryWarning / 2
            ? 'danger'
            : device.batteryLevel <= batteryWarning
              ? 'warning'
              : 'success',
      });
    }
    if (device.connectionState) {
      items.push({
        id: 'connection',
        icon:
          device.connectionState === 'online' ? <Wifi size={14} /> : <WifiOff size={14} />,
        label: t('settings.devices.connection'),
        value: device.connectionState === 'online' ? t('settings.devices.connected') : t('settings.devices.disconnected'),
        tone: device.connectionState === 'online' ? 'success' : 'danger',
      });
    }
    if (device.signalStrength !== undefined) {
      items.push({
        id: 'signal',
        icon: <Signal size={14} />,
        label: t('settings.devices.signal'),
        value: `${device.signalStrength} ${device.signalUnit || 'dBm'}`,
      });
    }
    if (device.lastDataUpdate !== undefined) {
      items.push({
        id: 'last-update',
        icon: <Clock3 size={14} />,
        label: t('settings.devices.lastData'),
        value: formatLastUpdate(device.lastDataUpdate, locale, t),
      });
    }
    return items;
  }, [batteryWarning, device, locale, t]);

  return (
    <div className="space-y-4">
      <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Icon size={23} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold tracking-[-0.03em]">
                {device.name}
              </h2>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.className}`}
              >
                <StatusIcon size={12} />
                {statusLabel}
              </span>
            </div>
            <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">
              {[device.areaName, device.manufacturer, device.model].filter(Boolean).join(' · ') ||
                t('settings.devices.infoUnavailable')}
            </p>
            <p className="mt-2 text-xs text-[color:var(--ui-text-tertiary)]">
              {device.entityCount} {device.entityCount === 1 ? t('settings.devices.entityLinked') : t('settings.devices.entitiesLinked')}
              {device.dashboardWidgetCount > 0
                ? ` · ${t('settings.devices.usedBy', { count: device.dashboardWidgetCount })}`
                : ''}
            </p>
          </div>
        </div>
        {telemetry.length > 0 ? <div className="mt-5"><DeviceTelemetryStrip items={telemetry} /></div> : null}
      </section>

      {device.issues.length > 0 ? (
        <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
          <h2 className="text-base font-semibold tracking-[-0.02em]">{t('settings.devices.needsAttention')}</h2>
          <div className="mt-3 divide-y divide-[color:var(--ui-separator)]">
            {device.issues.map((issue) => {
              const copy = translatedIssue(issue, device, t);
              return (
              <div key={issue.code} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                <CircleAlert
                  size={17}
                  className="mt-0.5 shrink-0 text-[color:var(--ui-warning)]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{copy.label}</p>
                  <p className="mt-0.5 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
                    {copy.detail}
                  </p>
                  {issue.code === 'entity_unavailable' || issue.code === 'entities_unavailable' ? (
                    <>
                      <DeviceEntityNames entities={device.unavailableEntities} />
                      <UnavailableEntityActions
                        entities={device.unavailableEntities}
                        configEntryId={device.configEntryId}
                        actions={issueActions}
                      />
                    </>
                  ) : null}
                  {issue.code === 'entities_orphaned' ? (
                    <>
                      <DeviceEntityNames entities={device.orphanedEntities} />
                      <OrphanedEntityActions entities={device.orphanedEntities} actions={issueActions} />
                    </>
                  ) : null}
                </div>
              </div>
              );
            })}
          </div>
          <DeviceIssueFeedback feedback={issueActions.feedback} />
          {device.updateAvailable ? (
            <button
              type="button"
              onClick={onOpenUpdates}
              className="ui-button mt-4 min-h-11 gap-2 px-4 text-sm font-semibold"
            >
              <DownloadCloud size={16} />
              {t('settings.devices.openUpdates')}
            </button>
          ) : null}
        </section>
      ) : null}

      <section className="dashboard-content-surface overflow-hidden rounded-xl">
        <div className="px-5 pb-3 pt-5 sm:px-6">
          <h2 className="text-base font-semibold tracking-[-0.02em]">{t('settings.devices.deviceEntities')}</h2>
          <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">
            {t('settings.devices.deviceEntitiesSubtitle')}
          </p>
        </div>
        {device.entities.length > 0 ? (
          <ul aria-label={t('settings.devices.entitiesAria', { name: device.name })}>
            {device.entities.map((entity) => (
              <li
                key={entity.id}
                className="flex min-w-0 items-center gap-3 border-t border-[color:var(--ui-separator)] px-5 py-3 sm:px-6"
              >
                {entity.diagnostic ? (
                  <Radio size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                ) : (
                  <Box size={16} className="shrink-0 text-[color:var(--ui-text-secondary)]" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{entity.name}</p>
                  <p className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-tertiary)]">
                    {entity.id}
                  </p>
                </div>
                <span
                  className={`max-w-[38%] truncate text-xs font-semibold ${
                    entity.unavailable
                      ? 'text-[color:var(--ui-danger)]'
                      : 'text-[color:var(--ui-text-secondary)]'
                  }`}
                >
                  {entity.unavailable ? t('settings.common.unavailable') : entity.value}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="border-t border-[color:var(--ui-separator)] px-6 py-10 text-center text-sm text-[color:var(--ui-text-secondary)]">
            {t('settings.devices.noLinkedEntities')}
          </div>
        )}
      </section>
    </div>
  );
}
