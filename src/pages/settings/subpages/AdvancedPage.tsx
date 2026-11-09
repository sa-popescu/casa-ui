// The Advanced page: developer mode, the version, the support diagnostics
// download and the devices' error log, for those who may switch developer
// mode.

import { Database, FileJson, Info, LifeBuoy } from 'lucide-react';
import GlassToggle from '../../../components/ui/GlassToggle';
import SettingsClientLogSection from '../../../components/settings/SettingsClientLogSection';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { InfoRow } from '../rows/InfoRow';
import { AccessDeniedNotice } from './AccessDeniedNotice';
import type { SupportDiagnosticsDownload } from './useSupportDiagnosticsDownload';

export function AdvancedPage({
  house,
  developerMode,
  onDeveloperModeChange,
  diagnostics,
  onNavigate,
}: {
  house: SettingsHouse;
  developerMode: boolean;
  onDeveloperModeChange: (value: boolean) => void;
  diagnostics: SupportDiagnosticsDownload;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  return (
    <SettingsDetailShell
      title={t('settings.advanced.title')}
      subtitle={t('settings.advanced.pageSubtitle')}
      onBack={() => onNavigate('/settings')}
    >
      {!security.can('developer_mode') ? (
        <AccessDeniedNotice message={t('settings.managed.denied')} />
      ) : (
        <div className="max-w-3xl space-y-4">
          <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold">{t('settings.advanced.developer')}</h2>
                <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">
                  {t('settings.advanced.developerSubtitle')}
                </p>
              </div>
              <GlassToggle
                checked={developerMode}
                onChange={onDeveloperModeChange}
                label={t('settings.advanced.developer')}
              />
            </div>
            <div className="mt-5 border-t border-[color:var(--ui-separator)] pt-5">
              <InfoRow icon={Info} title={t('settings.advanced.version')} subtitle={__APP_VERSION__} />
              <InfoRow
                icon={Database}
                title={t('settings.advanced.entities')}
                subtitle={t('settings.advanced.entitiesDetected', { count: Object.keys(house.states).length })}
              />
            </div>
          </section>
          <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <LifeBuoy
                size={21}
                className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]"
              />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{t('settings.advanced.support')}</h2>
                <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                  {t('settings.advanced.supportDescription')}
                </p>
                <button
                  type="button"
                  onClick={diagnostics.handleDownloadSupportDiagnostics}
                  className="ui-selected mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold"
                >
                  <FileJson size={16} />
                  {t('settings.advanced.downloadDiagnostics')}
                </button>
                {diagnostics.diagnosticsDownloaded ? (
                  <p
                    role="status"
                    className="mt-3 text-xs font-medium text-[color:var(--ui-text-secondary)]"
                  >
                    {t('settings.system.diagnosticsDownloaded')}
                  </p>
                ) : null}
              </div>
            </div>
          </section>
          {/* What broke on the devices of the house (casaui/client_log/list);
              the integration answers administrators only. */}
          <SettingsClientLogSection connected={house.connected} callApi={house.callApi} />
        </div>
      )}
    </SettingsDetailShell>
  );
}
