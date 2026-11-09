// The pages whose content the dashboard shell provides (people, connection,
// panel and configuration): the Settings frame around it, and who may open
// each one.

import type React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';
import { AccessDeniedNotice } from './AccessDeniedNotice';

/** The addresses this page draws. */
export const MANAGED_SETTINGS_PATHS: ReadonlySet<string> = new Set([
  '/settings/access',
  '/settings/connections',
  '/settings/panel',
  '/settings/data',
]);

export function ManagedSettingsPage({
  settingsPath,
  managedSectionContent,
  onNavigate,
}: {
  settingsPath: string;
  managedSectionContent?: React.ReactNode;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  // The panel preferences belong to the signed-in user alone (their own
  // landing page and sidebar), so every user may open them.
  const canOpenManagedPage =
    settingsPath === '/settings/connections' ||
    settingsPath === '/settings/panel' ||
    (settingsPath === '/settings/access' && security.can('manage_rooms')) ||
    (settingsPath === '/settings/data' &&
      (security.can('download_backup') ||
        security.can('restore_backup') ||
        security.can('reset_dashboard')));
  const managedPage =
    settingsPath === '/settings/access'
      ? {
          title: t('settings.access.title'),
          subtitle: t('settings.access.membersPageSubtitle'),
        }
      : settingsPath === '/settings/connections'
        ? {
            title: t('settings.hub.connection'),
            subtitle: t('settings.connections.statusSubtitle'),
          }
        : settingsPath === '/settings/panel'
          ? {
              title: t('settings.panel.title'),
              subtitle: t('settings.panel.subtitle'),
            }
          : {
            title: t('settings.config.title'),
            subtitle: t('settings.config.pageSubtitle'),
          };
  return (
    <SettingsDetailShell
      title={managedPage.title}
      subtitle={managedPage.subtitle}
      onBack={() => onNavigate('/settings')}
    >
      {!canOpenManagedPage ? (
        <AccessDeniedNotice message={t('settings.managed.denied')} />
      ) : managedSectionContent ?? (
        <section className="dashboard-content-surface rounded-xl p-5 text-sm text-[color:var(--ui-text-secondary)] sm:p-6">
          {t('settings.managed.unavailable')}
        </section>
      )}
    </SettingsDetailShell>
  );
}
