/**
 * The Security overview's header: the title, the pencil that starts edit mode
 * on a phone, the way into Activity, and the line for a setting not saved.
 */
import { Check, Pencil } from 'lucide-react';
import { PageActivityButton } from '../../../compact/shell/ShellActivity';
import { useI18n } from '../../../i18n/I18nProvider';
import { SecuritySettingsSaveError } from '../settings/SecuritySettingsSaveError';

export function SecurityPageHeader({
  canManageSecurity,
  isEditMode,
  isMobileSecurityEditMode,
  onToggleMobileEditMode,
  settingsSaveError,
}: {
  canManageSecurity: boolean;
  isEditMode: boolean;
  isMobileSecurityEditMode: boolean;
  onToggleMobileEditMode: () => void;
  settingsSaveError: string;
}) {
  const { t } = useI18n();
  return (
    <header className="dashboard-page-content-wide">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="dashboard-page-title">{t('security.page.title')}</h1>
          <p className="dashboard-page-subtitle">{t('security.page.subtitle')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canManageSecurity && !isEditMode ? (
            <button
              type="button"
              aria-label={t(isMobileSecurityEditMode ? 'security.page.editEnd' : 'security.page.editStart')}
              aria-pressed={isMobileSecurityEditMode}
              onClick={onToggleMobileEditMode}
              className="ui-control touch-target-44 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] md:hidden"
            >
              {isMobileSecurityEditMode ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            </button>
          ) : null}
          {/* Activity, one tap away on phones. */}
          <PageActivityButton />
        </div>
      </div>
      {settingsSaveError ? <div className="mt-3"><SecuritySettingsSaveError message={settingsSaveError} /></div> : null}
    </header>
  );
}
