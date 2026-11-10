// The layout history page under Configuration: the last saved versions of
// the dashboard layout, for those who may edit and restore it.

import type { ProfileHouseMember } from '../../../components/settings/settingsHouseAccessModel';
import SettingsLayoutVersionsSection from '../../../components/settings/SettingsLayoutVersionsSection';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import type {
  DashboardRevisionHistoryStatus,
  DashboardRevisionRecord,
} from '../../../services/dashboardRevisionHistory';
import type { DashboardLayoutSaveResult } from '../../../services/dashboard/layoutSaveResult';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';
import { AccessDeniedNotice } from './AccessDeniedNotice';

export function LayoutHistoryPage({
  layoutRevisions,
  layoutRevisionHistoryStatus,
  houseMembers,
  onRefreshLayoutRevisions,
  onRestoreLayoutRevision,
  onNavigate,
}: {
  layoutRevisions: DashboardRevisionRecord[];
  layoutRevisionHistoryStatus: DashboardRevisionHistoryStatus;
  houseMembers: ProfileHouseMember[];
  onRefreshLayoutRevisions?: () => Promise<boolean>;
  onRestoreLayoutRevision?: (revision: number) => Promise<DashboardLayoutSaveResult>;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const canOpenHistory =
    security.can('edit_dashboard') &&
    Boolean(onRefreshLayoutRevisions) &&
    Boolean(onRestoreLayoutRevision);
  return (
    <SettingsDetailShell
      title={t('settings.history.title')}
      subtitle={t('settings.history.subtitle')}
      onBack={() => onNavigate('/settings/data')}
    >
      {!canOpenHistory ? (
        <AccessDeniedNotice message={t('settings.history.denied')} />
      ) : (
        <SettingsLayoutVersionsSection
          revisions={layoutRevisions}
          status={layoutRevisionHistoryStatus}
          houseMembers={houseMembers}
          onRefresh={onRefreshLayoutRevisions!}
          onRestore={onRestoreLayoutRevision!}
        />
      )}
    </SettingsDetailShell>
  );
}
