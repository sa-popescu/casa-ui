// The part of the Configuration page about this device's layout: which
// device this is, where the configuration is stored, and the choice between
// the main layout and a layout of its own.

import { Check, ChevronRight, Download, Route, Smartphone } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  buttonMotionClass,
  renderSettingsIcon,
  selectedMarkClass,
  settingsDividerClass,
  settingsGroupClass,
  settingsRowClass,
  settingsSubtitleClass,
  settingsTitleClass,
  subduedTextClass,
  subtleTextClass,
} from './settingsRowStyles';

export type ActionFeedback = {
  tone: 'idle' | 'success' | 'error';
  text: string;
};

export function DeviceLayoutControls({
  normalizedDeviceId,
  dashboardConfigSyncMode,
  dashboardCurrentLayoutId,
  dashboardCurrentLayoutSource,
  dashboardCurrentUserIsMirror,
  isCurrentDeviceDetached,
  canManageCurrentDeviceLayout,
  isActionBusy,
  deviceLayoutFeedback,
  handleRelinkCurrentDeviceLayout,
  handleUnlinkCurrentDeviceLayout,
}: {
  normalizedDeviceId: string;
  dashboardConfigSyncMode: 'unknown' | 'shared' | 'user_data';
  dashboardCurrentLayoutId?: string;
  dashboardCurrentLayoutSource?: 'device' | 'default' | 'none';
  dashboardCurrentUserIsMirror: boolean;
  isCurrentDeviceDetached: boolean;
  canManageCurrentDeviceLayout: boolean;
  isActionBusy: boolean;
  deviceLayoutFeedback: ActionFeedback;
  handleRelinkCurrentDeviceLayout: () => void;
  handleUnlinkCurrentDeviceLayout: () => void;
}) {
  const { t } = useI18n();

  return (
    <>
      <div className={`mt-4 ${settingsGroupClass}`}>
        <div className={settingsRowClass}>
          {renderSettingsIcon(Smartphone)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.backup.deviceId')}</p>
          </div>
          <span className="max-w-[48%] truncate text-right text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {normalizedDeviceId || t('settings.common.unavailable')}
          </span>
        </div>
        <div className={settingsDividerClass} />
        <div className={settingsRowClass}>
          {renderSettingsIcon(Download)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.backup.storage')}</p>
          </div>
          <span className="max-w-[48%] truncate text-right text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {dashboardConfigSyncMode === 'shared'
              ? t('settings.backup.storageShared')
              : dashboardConfigSyncMode === 'user_data'
                ? t('settings.backup.storagePerAccount')
                : t('settings.backup.storageDetecting')}
          </span>
        </div>
        {dashboardCurrentLayoutId ? (
          <>
            <div className={settingsDividerClass} />
            <div className={settingsRowClass}>
              {renderSettingsIcon(Route)}
              <div className="min-w-0 flex-1">
                <p className={settingsTitleClass}>{t('settings.backup.currentLayout')}</p>
              </div>
              <span className="max-w-[48%] truncate text-right text-xs font-medium text-[color:var(--ui-text-secondary)]">
                {dashboardCurrentLayoutId}
                {dashboardCurrentLayoutSource ? ` (${dashboardCurrentLayoutSource})` : ''}
              </span>
            </div>
          </>
        ) : null}
      </div>

      <div className={`mt-4 ${settingsGroupClass}`}>
        <button
          type="button"
          onClick={handleRelinkCurrentDeviceLayout}
          disabled={!canManageCurrentDeviceLayout || isActionBusy}
          className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
        >
          {renderSettingsIcon(Route)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.backup.useMainLayout')}</p>
            <p className={settingsSubtitleClass}>{t('settings.backup.useMainLayoutDescription')}</p>
          </div>
          {!isCurrentDeviceDetached ? (
            <Check size={16} strokeWidth={2.5} aria-hidden="true" className={selectedMarkClass} />
          ) : (
            <ChevronRight size={16} className={subtleTextClass} />
          )}
        </button>
        <div className={settingsDividerClass} />
        <button
          type="button"
          onClick={handleUnlinkCurrentDeviceLayout}
          disabled={!canManageCurrentDeviceLayout || isActionBusy}
          className={`${settingsRowClass} disabled:cursor-not-allowed disabled:opacity-60 ${buttonMotionClass}`}
        >
          {renderSettingsIcon(Smartphone)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.backup.dedicatedLayout')}</p>
            <p className={settingsSubtitleClass}>{t('settings.backup.dedicatedLayoutDescription')}</p>
          </div>
          {isCurrentDeviceDetached ? (
            <Check size={16} strokeWidth={2.5} aria-hidden="true" className={selectedMarkClass} />
          ) : (
            <ChevronRight size={16} className={subtleTextClass} />
          )}
        </button>
        {dashboardCurrentUserIsMirror ? (
          <p className={`px-3.5 pb-3 text-[11px] ${subduedTextClass}`}>
            {t('settings.backup.mirrorLayout')}
          </p>
        ) : null}
        {deviceLayoutFeedback.text ? (
          <p
            className={`mt-2 px-3.5 pb-3 text-[11px] ${
              deviceLayoutFeedback.tone === 'error'
                ? 'text-[color:var(--ui-danger)]'
                : subduedTextClass
            }`}
          >
            {deviceLayoutFeedback.text}
          </p>
        ) : null}
      </div>
    </>
  );
}
