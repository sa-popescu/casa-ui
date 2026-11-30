// The card at the top of Settings that carries Casa UI's own update through
// its steps: install the release HACS offers, restart Home Assistant into it,
// reload this page onto it. Hidden when there is nothing to do.

import type { ReactNode } from 'react';
import { DownloadCloud, ExternalLink, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CasaUiUpdateState } from './useCasaUiUpdate';

export function CasaUiUpdateCard({
  update,
  isConnected,
  className = '',
}: {
  update: CasaUiUpdateState;
  isConnected: boolean;
  /** Placement, from the page that shows it. */
  className?: string;
}) {
  const { t } = useI18n();
  const { phase, version } = update;
  if (phase === 'none') return null;
  // Installing and restarting are for an administrator; reloading this page
  // onto a release the house already runs is for everyone.
  if ((phase === 'available' || phase === 'installing') && !update.canInstall) return null;
  if (phase === 'restart' && !update.canRestart && !update.canInstall) return null;

  const versionLabel = version ?? '';
  const pct = typeof update.percentage === 'number' ? Math.round(update.percentage) : null;

  let title: string;
  let detail: string;
  if (phase === 'available') {
    title = t('settings.casaUiUpdate.availableTitle', { version: versionLabel });
    detail = t('settings.casaUiUpdate.availableDetail');
  } else if (phase === 'installing') {
    title = t('settings.casaUiUpdate.installingTitle', { version: versionLabel });
    detail = pct != null ? t('settings.updates.progressPercent', { value: pct }) : t('settings.updates.progress');
  } else if (phase === 'restart') {
    title = t('settings.casaUiUpdate.restartTitle', { version: versionLabel });
    detail = update.restarting
      ? t('settings.casaUiUpdate.restarting')
      : update.canRestart
        ? t('settings.casaUiUpdate.restartDetail')
        : t('settings.casaUiUpdate.restartAdminOnly');
  } else {
    title = t('settings.casaUiUpdate.reloadTitle', { version: versionLabel });
    detail = t('settings.casaUiUpdate.reloadDetail');
  }

  const error =
    update.error === 'install'
      ? t('settings.updates.installFailed')
      : update.error === 'restart'
        ? t('settings.system.restartNotStarted')
        : null;
  const disabled = !isConnected || update.busy;
  const primaryClass =
    'flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[color:var(--ui-accent-strong)] px-4 text-xs font-semibold text-[color:var(--ui-accent-contrast)] transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-45';

  let action: ReactNode = null;
  if (phase === 'available') {
    action = (
      <button type="button" onClick={() => void update.install()} disabled={disabled} className={primaryClass}>
        {update.busy ? <Loader2 size={14} className="animate-spin" /> : <DownloadCloud size={14} />}
        {t('settings.updates.install')}
      </button>
    );
  } else if (phase === 'restart' && update.canRestart) {
    action = (
      <button
        type="button"
        onClick={() => void update.restart()}
        disabled={disabled || update.restarting}
        className={primaryClass}
      >
        {update.busy || update.restarting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
        {t('settings.casaUiUpdate.restart')}
      </button>
    );
  } else if (phase === 'reload') {
    action = (
      <button type="button" onClick={update.reload} className={primaryClass}>
        <RefreshCw size={14} />
        {t('settings.casaUiUpdate.reload')}
      </button>
    );
  }

  return (
    <div className={className}>
      <section
        aria-live="polite"
        data-testid="casaui-update-card"
        className="rounded-[var(--ui-radius-tile)] border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-4 py-4"
      >
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[color:rgb(var(--ui-accent-rgb)/0.12)] text-[color:var(--ui-accent-text)]">
            {phase === 'installing' ? <Loader2 size={18} className="animate-spin" /> : <DownloadCloud size={18} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{title}</p>
            <p className="mt-0.5 text-xs text-[color:var(--ui-text-secondary)]">{detail}</p>
            {phase === 'installing' && pct != null ? (
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--ui-separator)]">
                <div
                  className="h-full rounded-full bg-[color:var(--ui-accent)] transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                />
              </div>
            ) : null}
            {error ? <p className="mt-2 text-[11px] font-medium text-[color:var(--ui-danger)]">{error}</p> : null}
            {!isConnected && phase !== 'reload' && !update.restarting ? (
              <p className="mt-2 text-[11px] text-[color:var(--ui-text-secondary)]">{t('settings.updates.offline')}</p>
            ) : null}
          </div>
        </div>
        {action || (phase === 'available' && update.releaseUrl) ? (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {phase === 'available' && update.releaseUrl ? (
              <a
                href={update.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-button min-h-11 gap-1.5 px-4 text-xs font-semibold"
              >
                <ExternalLink size={14} />
                {t('settings.casaUiUpdate.whatsNew')}
              </a>
            ) : null}
            {action}
          </div>
        ) : null}
      </section>
    </div>
  );
}
