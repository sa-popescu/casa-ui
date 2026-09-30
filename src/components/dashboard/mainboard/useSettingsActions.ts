import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardSecurityValue } from '../../../security/dashboardAccess';
import {
  clearManagedDashboardStorage,
  createDashboardBackupPayload,
  parseDashboardBackup,
  restoreDashboardBackup,
  serializeDashboardBackup,
} from '../../../services/configBackup';
import type { DashboardResetProgressReporter } from '../../../services/dashboardReset';
import { acknowledgeAuthoritativeDashboardReset } from '../../../services/dashboardResetClient';
import type { DashboardPersistence } from './useDashboardPersistence';

const BACKUP_FILENAME_PREFIX = 'ha-dashboard-backup';

/**
 * Settings' data actions: a backup of this device's configuration, restoring
 * one, and resetting the house. Each one checks the capability it needs again
 * here, not only in the screen that offers it.
 */
export function useSettingsActions({
  dashboardSecurity,
  persistence,
  setDeveloperMode,
}: {
  dashboardSecurity: DashboardSecurityValue;
  persistence: DashboardPersistence;
  setDeveloperMode: (value: boolean) => void;
}) {
  const { t } = useI18n();

  const downloadConfigurationBackup = () => {
    if (typeof window === 'undefined' || !dashboardSecurity.can('download_backup')) {
      return;
    }
    const payload = createDashboardBackupPayload(window.localStorage);
    const backupJson = serializeDashboardBackup(payload);
    const safeTimestamp = payload.exportedAt.replace(/[:.]/g, '-');
    const fileName = `${BACKUP_FILENAME_PREFIX}-${safeTimestamp}.json`;
    const blob = new Blob([backupJson], { type: 'application/json;charset=utf-8' });
    const downloadUrl = window.URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(downloadUrl);
  };

  const restoreConfigurationFromFile = async (file: File) => {
    if (typeof window === 'undefined' || !dashboardSecurity.can('restore_backup')) {
      return;
    }
    const rawBackup = await file.text();
    const payload = parseDashboardBackup(rawBackup);
    restoreDashboardBackup(payload, window.localStorage);
    window.location.reload();
  };

  const resetAllConfiguration = async (reportProgress?: DashboardResetProgressReporter) => {
    if (typeof window === 'undefined' || !dashboardSecurity.can('reset_dashboard')) {
      return;
    }

    const resetResult = await persistence.persistence.resetAuthoritativeConfiguration(reportProgress);
    if (resetResult.status !== 'reset') {
      const message = resetResult.status === 'offline'
        ? t('home.reset.offline')
        : resetResult.status === 'unauthorized'
          ? t('surface.reset.unauthorized')
          : resetResult.status === 'unsupported'
            ? t('surface.reset.unsupported')
            : t('surface.reset.unconfirmed');
      throw new Error(message);
    }
    const authoritativeResetMarker = resetResult.marker;

    reportProgress?.('clearing_device');
    clearManagedDashboardStorage(window.localStorage);
    if (authoritativeResetMarker) {
      acknowledgeAuthoritativeDashboardReset(window.localStorage, authoritativeResetMarker);
    }
    reportProgress?.('restarting');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 450));
    window.location.reload();
  };

  const handleDeveloperModeChange = (nextValue: boolean) => {
    if (!dashboardSecurity.can('developer_mode')) {
      return;
    }
    setDeveloperMode(nextValue);
  };

  return {
    downloadConfigurationBackup,
    restoreConfigurationFromFile,
    resetAllConfiguration,
    handleDeveloperModeChange,
  };
}
