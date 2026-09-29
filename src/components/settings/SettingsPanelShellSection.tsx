import { type ComponentType } from 'react';
import { AlertTriangle, ExternalLink, Home, PanelLeftClose } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import useHaShellPreferences from '../../hooks/useHaShellPreferences';
import { resolveHaShellAccess } from '../../services/haShellPreferences';
import GlassToggle from '../ui/GlassToggle';

export type SettingsPanelShellSectionProps = {
  /** Whether the panel bridge is live; the default-panel write needs it. */
  isBridgeAvailable: boolean;
  callHaApi: <TResponse = unknown>(
    message: Record<string, unknown>,
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<TResponse | null>;
};

const settingsGroupClass = 'dashboard-content-surface overflow-hidden rounded-xl';
const settingsRowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left';
const settingsIconClass =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]';
const settingsTitleClass = 'text-sm font-medium text-[color:var(--ui-text-primary)]';
const settingsSubtitleClass =
  'mt-0.5 text-xs leading-snug text-[color:var(--ui-text-secondary)]';
const noticeClass =
  'mt-2 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-2.5 text-xs leading-snug text-[color:var(--ui-text-secondary)]';

function renderIcon(Icon: ComponentType<{ size?: number; className?: string }>) {
  return (
    <span className={settingsIconClass}>
      <Icon size={16} />
    </span>
  );
}

export function SettingsPanelShellSection({
  isBridgeAvailable,
  callHaApi,
}: SettingsPanelShellSectionProps) {
  const { t } = useI18n();
  const { defaultPanel, sidebar, setDefaultPanelEnabled, setSidebarHidden } =
    useHaShellPreferences({ isBridgeAvailable, callHaApi });

  // The way back into Home Assistant's own interface. `/profile` is used
  // rather than `/lovelace` because the default Lovelace dashboard can be
  // replaced or removed, while every authenticated user always has a profile
  // page. It renders inside the Home Assistant shell with its own toolbar, so
  // the navigation drawer is reachable from there even while the sidebar is
  // hidden. `_top` breaks out of the panel iframe, which is same-origin.
  const shellAccess = resolveHaShellAccess();
  const homeAssistantHref = shellAccess.available ? '/profile' : null;

  const describeUnavailable = (
    reason: string | null,
  ): string => {
    if (reason === 'not_embedded') return t('settings.panel.unavailable.notEmbedded');
    if (reason === 'cross_origin') return t('settings.panel.unavailable.crossOrigin');
    if (reason === 'storage_blocked') return t('settings.panel.unavailable.storageBlocked');
    if (reason === 'shell_missing') return t('settings.panel.unavailable.shellMissing');
    if (reason === 'bridge_unavailable') return t('settings.panel.unavailable.bridge');
    return t('settings.panel.unavailable.generic');
  };

  return (
    <div className="max-w-2xl pb-6">
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
        {t('settings.panel.intro')}
      </p>

      <div className={`mt-4 ${settingsGroupClass}`}>
        <div className={settingsRowClass}>
          {renderIcon(Home)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.panel.defaultPanel.title')}</p>
            <p className={settingsSubtitleClass}>
              {t('settings.panel.defaultPanel.description')}
            </p>
          </div>
          <GlassToggle
            checked={defaultPanel.isDefault}
            busy={defaultPanel.isBusy || defaultPanel.status === 'loading'}
            disabled={defaultPanel.status === 'unavailable'}
            onChange={(nextValue) => {
              void setDefaultPanelEnabled(nextValue);
            }}
            label={t('settings.panel.defaultPanel.title')}
          />
        </div>
      </div>

      {defaultPanel.status === 'unavailable' ? (
        <p className={noticeClass}>{describeUnavailable(defaultPanel.reason)}</p>
      ) : null}
      {defaultPanel.error ? (
        <p className={noticeClass}>{t('settings.panel.defaultPanel.failed')}</p>
      ) : null}

      <div className={`mt-4 ${settingsGroupClass}`}>
        <div className={settingsRowClass}>
          {renderIcon(PanelLeftClose)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.panel.sidebar.title')}</p>
            <p className={settingsSubtitleClass}>{t('settings.panel.sidebar.description')}</p>
          </div>
          <GlassToggle
            checked={sidebar.isHidden}
            busy={sidebar.isBusy || sidebar.status === 'loading'}
            disabled={sidebar.status === 'unavailable'}
            onChange={(nextValue) => {
              void setSidebarHidden(nextValue);
            }}
            label={t('settings.panel.sidebar.title')}
          />
        </div>
      </div>

      <div className={`${noticeClass} flex items-start gap-2.5`}>
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <span>{t('settings.panel.sidebar.warning')}</span>
      </div>

      {sidebar.status === 'unavailable' ? (
        <p className={noticeClass}>{describeUnavailable(sidebar.reason)}</p>
      ) : null}
      {sidebar.requiresReload ? (
        <p className={noticeClass}>{t('settings.panel.sidebar.reloadNeeded')}</p>
      ) : null}
      {sidebar.accountError ? (
        <p className={noticeClass}>{t('settings.panel.sidebar.accountFailed')}</p>
      ) : null}

      {homeAssistantHref ? (
        <div className={`mt-4 ${settingsGroupClass}`}>
          <a
            href={homeAssistantHref}
            target="_top"
            rel="noreferrer"
            className={`${settingsRowClass} transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]`}
          >
            {renderIcon(ExternalLink)}
            <div className="min-w-0 flex-1">
              <p className={settingsTitleClass}>{t('settings.panel.escapeHatch.title')}</p>
              <p className={settingsSubtitleClass}>
                {t('settings.panel.escapeHatch.description')}
              </p>
            </div>
          </a>
        </div>
      ) : null}
    </div>
  );
}

export default SettingsPanelShellSection;
