import { useRef, useState, type ChangeEvent } from 'react';
import {
  ChevronRight,
  Download,
  History,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useDashboardSecurity } from '../../security/dashboardAccess';
import { useSensitiveActionGate } from '../../security/SensitiveActionGate';
import type {
  DashboardResetProgressReporter,
  DashboardResetStage,
} from '../../services/dashboardReset';
import type { DashboardAppearance } from '../../theme/dashboardTheme';
import { useI18n } from '../../i18n/I18nProvider';
import { DeviceLayoutControls, type ActionFeedback } from './dataBackup/DeviceLayoutControls';
import { ResetProgressModal } from './dataBackup/ResetProgressModal';
import {
  buttonMotionClass,
  errorTextClass,
  renderSettingsIcon,
  sectionShellClass,
  settingsDividerClass,
  settingsGroupClass,
  settingsRowClass,
  settingsSubtitleClass,
  settingsTitleClass,
  subduedTextClass,
  subtleTextClass,
} from './dataBackup/settingsRowStyles';

// The Casa UI configuration: export, restore, layout versions and reset.
// Home Assistant's own backups are on the System page; developer mode is on
// Advanced.
export type SettingsDataBackupSectionProps = {
  /** @deprecated The colours come from the theme tokens now. */
  appearance?: DashboardAppearance;
  /** @deprecated Developer mode is switched on the Advanced page only. */
  developerMode?: boolean;
  /** @deprecated See developerMode. */
  onDeveloperModeChange?: (value: boolean) => void;
  onDownloadBackup: () => void;
  onRestoreBackup: (file: File) => Promise<void>;
  onResetAll: (reportProgress?: DashboardResetProgressReporter) => Promise<void>;
  onOpenLayoutVersions?: () => void;
  enterpriseControlsEnabled?: boolean;
  dashboardDeviceId?: string;
  dashboardCurrentUserId?: string;
  dashboardCurrentLayoutId?: string;
  dashboardCurrentLayoutSource?: 'device' | 'default' | 'none';
  dashboardCurrentUserIsMirror?: boolean;
  dashboardConfigSyncMode?: 'unknown' | 'shared' | 'user_data';
  isCurrentDeviceDetached?: boolean;
  onUnlinkCurrentDevice?: (userId: string, deviceId: string) => void;
  onRelinkCurrentDevice?: (userId: string, deviceId: string) => void;
};

function normalizeError(error: unknown, fallback: string) {
  return error instanceof Error && error.message
    ? error.message
    : fallback;
}

export function SettingsDataBackupSection({
  onDownloadBackup,
  onRestoreBackup,
  onResetAll,
  onOpenLayoutVersions,
  enterpriseControlsEnabled = false,
  dashboardDeviceId,
  dashboardCurrentUserId,
  dashboardCurrentLayoutId,
  dashboardCurrentLayoutSource,
  dashboardCurrentUserIsMirror = false,
  dashboardConfigSyncMode = 'unknown',
  isCurrentDeviceDetached = false,
  onUnlinkCurrentDevice,
  onRelinkCurrentDevice,
}: SettingsDataBackupSectionProps) {
  const { t } = useI18n();
  const dashboardSecurity = useDashboardSecurity();
  const sensitiveGate = useSensitiveActionGate();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isActionBusy, setIsActionBusy] = useState(false);
  const [resetStage, setResetStage] = useState<DashboardResetStage | null>(null);
  const [deviceLayoutFeedback, setDeviceLayoutFeedback] = useState<ActionFeedback>({
    tone: 'idle',
    text: '',
  });

  const normalizedCurrentUserId =
    typeof dashboardCurrentUserId === 'string' ? dashboardCurrentUserId.trim() : '';
  const normalizedDeviceId =
    typeof dashboardDeviceId === 'string' ? dashboardDeviceId.trim() : '';
  const canManageCurrentDeviceLayout =
    enterpriseControlsEnabled &&
    normalizedCurrentUserId.length > 0 &&
    normalizedDeviceId.length > 0 &&
    Boolean(onRelinkCurrentDevice) &&
    Boolean(onUnlinkCurrentDevice);

  const handleDownloadBackup = () => {
    if (!dashboardSecurity.can('download_backup')) {
      return;
    }
    setActionError(null);
    try {
      onDownloadBackup();
    } catch (error) {
      setActionError(normalizeError(error, t('settings.connection.operationFailed')));
    }
  };

  const handleRestoreBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !dashboardSecurity.can('restore_backup')) {
      return;
    }

    const authorized = await sensitiveGate.authorize({
      action: 'restore_backup',
      capability: 'restore_backup',
      title: t('settings.backup.restorePrompt'),
      description: t('settings.backup.restoreDescription', {
        file: file.name,
        size: Math.max(1, Math.round(file.size / 1024)),
      }),
    });
    if (!authorized) {
      return;
    }

    setActionError(null);
    setIsActionBusy(true);
    try {
      await onRestoreBackup(file);
    } catch (error) {
      setActionError(normalizeError(error, t('settings.connection.operationFailed')));
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleResetAll = async () => {
    if (!dashboardSecurity.can('reset_dashboard')) {
      return;
    }
    const authorized = await sensitiveGate.authorize({
      action: 'reset_dashboard',
      capability: 'reset_dashboard',
      title: t('settings.backup.resetPrompt'),
      description: t('settings.backup.resetDescription'),
      confirmationPhrase: 'RESET',
    });
    if (!authorized) {
      return;
    }

    setActionError(null);
    setIsActionBusy(true);
    setResetStage('preparing');
    try {
      await onResetAll(setResetStage);
    } catch (error) {
      setResetStage(null);
      setActionError(normalizeError(error, t('settings.connection.operationFailed')));
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleRelinkCurrentDeviceLayout = () => {
    if (
      !canManageCurrentDeviceLayout ||
      !onRelinkCurrentDevice ||
      !dashboardSecurity.can('edit_dashboard')
    ) {
      return;
    }
    onRelinkCurrentDevice(normalizedCurrentUserId, normalizedDeviceId);
    setDeviceLayoutFeedback({
      tone: 'success',
      text: t('settings.backup.mainLayoutApplied'),
    });
  };

  const handleUnlinkCurrentDeviceLayout = () => {
    if (
      !canManageCurrentDeviceLayout ||
      !onUnlinkCurrentDevice ||
      !dashboardSecurity.can('edit_dashboard')
    ) {
      return;
    }
    onUnlinkCurrentDevice(normalizedCurrentUserId, normalizedDeviceId);
    setDeviceLayoutFeedback({
      tone: 'success',
      text: t('settings.backup.dedicatedLayoutCreated'),
    });
  };

  return (
    <section className={`max-w-2xl ${sectionShellClass}`}>
      <p className={`px-1 text-xs leading-5 ${subduedTextClass}`}>
        {t('settings.config.description')}
      </p>

      {enterpriseControlsEnabled ? (
        <DeviceLayoutControls
          normalizedDeviceId={normalizedDeviceId}
          dashboardConfigSyncMode={dashboardConfigSyncMode}
          dashboardCurrentLayoutId={dashboardCurrentLayoutId}
          dashboardCurrentLayoutSource={dashboardCurrentLayoutSource}
          dashboardCurrentUserIsMirror={dashboardCurrentUserIsMirror}
          isCurrentDeviceDetached={isCurrentDeviceDetached}
          canManageCurrentDeviceLayout={canManageCurrentDeviceLayout}
          isActionBusy={isActionBusy}
          deviceLayoutFeedback={deviceLayoutFeedback}
          handleRelinkCurrentDeviceLayout={handleRelinkCurrentDeviceLayout}
          handleUnlinkCurrentDeviceLayout={handleUnlinkCurrentDeviceLayout}
        />
      ) : null}

      <div className={`mt-4 ${settingsGroupClass}`}>
        {dashboardSecurity.can('edit_dashboard') && onOpenLayoutVersions ? (
          <>
            <button
              type="button"
              onClick={onOpenLayoutVersions}
              disabled={isActionBusy}
              className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
            >
              {renderSettingsIcon(History)}
              <div className="min-w-0 flex-1">
                <p className={settingsTitleClass}>{t('settings.history.title')}</p>
                <p className={settingsSubtitleClass}>{t('settings.backup.lastFive')}</p>
              </div>
              <ChevronRight size={16} className={subtleTextClass} />
            </button>
            <div className={settingsDividerClass} />
          </>
        ) : null}
        {dashboardSecurity.can('download_backup') ? (
          <button
            type="button"
            onClick={handleDownloadBackup}
            disabled={isActionBusy}
            className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
          >
            {renderSettingsIcon(Download)}
            <div className="min-w-0 flex-1">
              <p className={settingsTitleClass}>{t('settings.config.export')}</p>
            </div>
            <ChevronRight size={16} className={subtleTextClass} />
          </button>
        ) : null}

        {dashboardSecurity.can('restore_backup') ? (
          <>
            <div className={settingsDividerClass} />
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              disabled={isActionBusy}
              className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
            >
              {renderSettingsIcon(Upload)}
              <div className="min-w-0 flex-1">
                <p className={settingsTitleClass}>{t('settings.backup.restoreFile')}</p>
              </div>
              <ChevronRight size={16} className={subtleTextClass} />
            </button>
          </>
        ) : null}

        {dashboardSecurity.can('reset_dashboard') ? (
          <>
            <div className={settingsDividerClass} />
            <button
              type="button"
              onClick={() => {
                void handleResetAll();
              }}
              disabled={isActionBusy}
              className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
            >
              {renderSettingsIcon(RotateCcw)}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[color:var(--ui-danger)]">{t('settings.backup.totalReset')}</p>
              </div>
              <ChevronRight size={16} className={subtleTextClass} />
            </button>
          </>
        ) : null}
      </div>

      <input
        ref={restoreInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(event) => {
          void handleRestoreBackup(event);
        }}
      />

      {actionError ? <p className={`mt-3 ${errorTextClass}`}>{actionError}</p> : null}

      <ResetProgressModal resetStage={resetStage} />
    </section>
  );
}

export default SettingsDataBackupSection;
