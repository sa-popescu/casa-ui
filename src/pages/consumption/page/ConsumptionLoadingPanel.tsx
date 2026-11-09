/**
 * The Consumption page's placeholder while Home Assistant's states are still
 * on their way.
 */
import { useI18n } from '../../../i18n/I18nProvider';

/**
 * Shown while Home Assistant's states are on their way. Without it the setup
 * panel flashed first and said nothing was configured.
 */
export function ConsumptionLoadingPanel() {
  const { t } = useI18n();
  return (
    <section
      className="mt-6 w-full max-w-[1280px] space-y-4"
      role="status"
      aria-live="polite"
      aria-label={t('consumption.insight.loading')}
    >
      {[0, 1].map((index) => (
        <div key={index} className="dashboard-content-surface rounded-xl p-4 sm:p-6" aria-hidden="true">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 shrink-0 rounded-xl bg-[color:var(--ui-fill-secondary)] motion-safe:animate-pulse" />
            <span className="h-4 w-40 rounded-md bg-[color:var(--ui-fill-secondary)] motion-safe:animate-pulse" />
          </div>
          <div className="mt-5 h-20 rounded-xl bg-[color:var(--ui-fill-tertiary)] motion-safe:animate-pulse" />
        </div>
      ))}
    </section>
  );
}
