// The support centre at /support, reached from the profile.

import SupportFeedbackSection from '../../../components/settings/SupportFeedbackSection';
import type { HaConnectionStatus } from '../../../hooks/useHaLiveConnection';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';

export function SupportPage({ haStatus, onNavigate }: { haStatus: HaConnectionStatus; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  return (
    <SettingsDetailShell
      title={t('settings.support.title')}
      subtitle={t('settings.support.subtitle')}
      onBack={() => onNavigate('/profile')}
      backLabel={t('settings.profile.back')}
    >
      {/* The diagnostics download lives on Advanced; an administrator gets
          a way there, a member the reason there is none. */}
      <SupportFeedbackSection
        appVersion={__APP_VERSION__}
        haStatus={haStatus}
        onOpenDiagnostics={
          security.can('developer_mode') ? () => onNavigate('/settings/advanced') : undefined
        }
      />
    </SettingsDetailShell>
  );
}
