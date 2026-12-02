// The words of the Devices pages: a status, an issue with its explanation,
// and how long ago a device last sent data.

import type { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceHealthIssue, DeviceHealthSnapshot, DeviceHealthStatus } from '../deviceHealthModel';

export type Translate = ReturnType<typeof useI18n>['t'];

export function translatedStatusLabel(status: DeviceHealthStatus, t: Translate) {
  if (status === 'operational') return t('settings.devices.status.operational');
  if (status === 'warning') return t('settings.devices.status.warning');
  if (status === 'offline') return t('settings.devices.status.offline');
  return t('settings.devices.status.unknown');
}

export function translatedIssue(
  issue: DeviceHealthIssue,
  device: DeviceHealthSnapshot,
  t: Translate,
) {
  switch (issue.code) {
    case 'connection_unavailable':
      return {
        label: t('settings.devices.issue.connectionUnavailable'),
        detail: t('settings.devices.issue.connectionUnavailableDetail'),
      };
    case 'connectivity_off':
      return {
        label: t('settings.devices.issue.connectivityOff'),
        detail: t('settings.devices.issue.connectivityOffDetail'),
      };
    case 'entities_unavailable':
      return {
        label: t('settings.devices.issue.entitiesUnavailable'),
        detail: t('settings.devices.issue.entitiesUnavailableDetail'),
      };
    case 'entity_unavailable':
      return {
        label: t('settings.devices.issue.entityUnavailable'),
        detail: t('settings.devices.issue.entityUnavailableDetail', {
          count: device.unavailableEntityCount,
        }),
      };
    case 'entities_orphaned':
      return {
        label: t('settings.devices.issue.entitiesOrphaned'),
        detail: t('settings.devices.issue.entitiesOrphanedDetail', {
          count: device.orphanedEntities.length,
        }),
      };
    case 'battery_low':
      return {
        label: t('settings.devices.issue.batteryLow', {
          level: device.batteryLevel ?? 0,
        }),
        detail: t('settings.devices.issue.batteryLowDetail'),
      };
    case 'update_available': {
      const count = device.updateEntityIds.length;
      return {
        label: t('settings.devices.issue.updateAvailable'),
        detail: count === 1
          ? t('settings.devices.issue.updateAvailableOneDetail')
          : t('settings.devices.issue.updateAvailableManyDetail', { count }),
      };
    }
  }
}

export function formatLastUpdate(
  timestamp: number | undefined,
  locale: string,
  t: ReturnType<typeof useI18n>['t'],
) {
  if (timestamp === undefined) return t('settings.common.unavailable');
  const elapsedMinutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (elapsedMinutes < 1) return t('settings.common.now');
  if (elapsedMinutes < 60) return t('settings.common.minutesAgo', { count: elapsedMinutes });
  const elapsedHours = Math.round(elapsedMinutes / 60);
  if (elapsedHours < 24) return t('settings.common.hoursAgo', { count: elapsedHours });
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
  }).format(timestamp);
}
