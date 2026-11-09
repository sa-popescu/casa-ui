// The alert preferences page: which home attention categories raise an
// alert, and the alerts dismissed for now.

import { useHomeAttentionPreferences } from '../../../components/homeAttention/homeAttentionPreferences';
import { useHomeAttentionSuppressions } from '../../../components/homeAttention/homeAttentionSuppressions';
import SettingsAttentionSection from '../../../components/settings/SettingsAttentionSection';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';

export function AttentionPage({ onNavigate }: { onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const {
    preferences: attentionPreferences,
    setPreferences: setAttentionPreferences,
    resetPreferences: resetAttentionPreferences,
  } = useHomeAttentionPreferences();
  const {
    suppressions: attentionSuppressions,
    clearSuppressions: clearAttentionSuppressions,
    releaseItem: releaseAttentionSuppression,
  } = useHomeAttentionSuppressions();
  const canConfigureDashboard = security.can('edit_dashboard');
  // The preferences are one household choice kept in Home Assistant: an
  // administrator edits them, everyone else reads them with a note saying so.
  return (
    <SettingsDetailShell
      title={t('settings.attention.title')}
      subtitle={t('settings.attention.pageSubtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <SettingsAttentionSection
        preferences={attentionPreferences}
        onChange={setAttentionPreferences}
        onReset={resetAttentionPreferences}
        readOnly={!canConfigureDashboard}
        suppressedCount={attentionSuppressions.length}
        onClearSuppressions={clearAttentionSuppressions}
        suppressions={attentionSuppressions}
        onReleaseSuppression={releaseAttentionSuppression}
      />
    </SettingsDetailShell>
  );
}
