/**
 * The status line under the Consumption page's title: a coloured dot, the
 * "monitoring" label, the state, and the sentence that restates it. It is a
 * live region, so a change of state is announced.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { SmartInsight, SmartInsightVisual } from './smartInsightModel';

export function SmartInsightLine({
  smartInsight,
  smartInsightVisual,
}: {
  smartInsight: SmartInsight;
  smartInsightVisual: SmartInsightVisual;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-4 max-w-3xl" aria-live="polite">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', smartInsightVisual.dotClassName)} />
        <span className="text-[0.68rem] font-semibold uppercase leading-none tracking-[0.18em] text-[color:var(--ui-text-tertiary)]">
          {t('consumption.page.monitoring')}
        </span>
        <span
          className="h-px w-10 bg-gradient-to-r from-[color:var(--ui-separator)] to-transparent"
          aria-hidden="true"
        />
        <span
          className={cn(
            'text-[0.68rem] font-semibold uppercase leading-none tracking-[0.18em]',
            smartInsightVisual.textClassName,
          )}
        >
          {t(smartInsightVisual.labelKey)}
        </span>
      </div>
      <p className="mt-2 max-w-[46rem] text-sm font-medium leading-relaxed text-[color:var(--ui-text-secondary)] sm:text-[0.95rem]">
        {smartInsight.text}
      </p>
    </div>
  );
}
