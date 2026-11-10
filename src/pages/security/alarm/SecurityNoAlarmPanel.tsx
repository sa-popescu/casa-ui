/**
 * The card shown in place of the shield when Home Assistant has no alarm panel.
 */
import { ShieldOff } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

/**
 * Home Assistant has no alarm panel at all. That is a fact about the setup, not
 * a lost connection, so the hub says so in a small card instead of an
 * unavailable shield with controls that could never work.
 */
export function SecurityNoAlarmPanel() {
  const { t } = useI18n();
  return (
    <section
      className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6"
      aria-labelledby="security-no-alarm-panel-title"
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] sm:h-11 sm:w-11">
          <ShieldOff className="h-4 w-4 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id="security-no-alarm-panel-title"
            className="truncate text-xl font-semibold text-[color:var(--ui-text-primary)] sm:text-[1.45rem]"
          >
            {t('security.shield.title')}
          </h2>
          <p className="mt-0.5 text-sm font-medium text-[color:var(--ui-text-secondary)]">
            {t('security.shield.noPanel.title')}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
        {t('security.shield.noPanel.description')}
      </p>
    </section>
  );
}
