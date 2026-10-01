import { Puzzle, RefreshCw } from 'lucide-react';
import GlassButton from '../ui/GlassButton';
import { useI18n } from '../../i18n/I18nProvider';

/**
 * Home Assistant is connected but does not answer the Casa UI integration's
 * shared document commands (casaui/config/get): the integration is missing,
 * not loaded or older than this app, or the panel file is. The layout and the
 * house settings can then be neither read nor saved, and nothing falls back to
 * another place, so the dashboard says it plainly instead of looking empty.
 */
export function CasaUiIntegrationBanner({ onReload }: { onReload: () => void }) {
  const { t } = useI18n();
  return (
    <section
      role="alert"
      aria-live="assertive"
      data-testid="casaui-integration-missing"
      className="ui-panel fixed inset-x-3 bottom-[calc(var(--app-safe-bottom)+5.25rem)] z-[230] mx-auto max-w-xl p-3.5 text-[color:var(--ui-text-primary)] sm:p-4 md:bottom-auto md:top-5"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_10%,transparent)] text-[color:var(--ui-danger)]">
          <Puzzle size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
            {t('home.persistence.integrationMissingTitle')}
          </h2>
          <p className="mt-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
            {t('home.persistence.integrationMissing')}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2">
        <GlassButton size="sm" onClick={onReload} className="w-full justify-center">
          <RefreshCw size={14} aria-hidden />
          {t('home.persistence.reload')}
        </GlassButton>
      </div>
    </section>
  );
}

export default CasaUiIntegrationBanner;
