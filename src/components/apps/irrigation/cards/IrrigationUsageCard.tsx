// The weekly water use card that compares this week with the average.

import { useI18n } from '../../../../i18n/I18nProvider';
import type { UsageCardProps } from './irrigationUsageCardProps';

export function IrrigationUsageCard({ usage, average, savingsLabel, positiveSavings, bars }: UsageCardProps) {
  const { t, formatNumber } = useI18n();
  const usageVsAverage =
    usage === null || average === null
      ? null
      : Math.max(0, Math.min(999, Math.round((usage / Math.max(average, 1)) * 100)));
  return (
    <div className="h-full rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.weekly')}</p>
          <p className="mt-1 text-2xl font-semibold tracking-[-0.04em]">
            {usageVsAverage === null ? '—' : `${usageVsAverage}%`}
          </p>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">
            {usageVsAverage === null ? t('irrigation.usage.noMeter') : t('irrigation.usage.ofAverage')}
          </p>
        </div>
        {savingsLabel ? (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${positiveSavings ? 'bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]' : 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'}`}>
            {savingsLabel}
          </span>
        ) : null}
      </div>
      <div className="mt-4 flex h-14 items-end gap-1">
        {bars.map((value, index) => (
          <span key={`${value}-${index}`} className="block min-w-0 flex-1 rounded-full bg-[color:var(--ui-tone-power-icon-bg)]" style={{ height: `${Math.max(14, value)}%`, opacity: index === 3 ? 1 : 0.55 }} />
        ))}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.water')}</p>
          <p className="mt-0.5 text-lg font-semibold">
            {usage === null ? '—' : `${formatNumber(usage)} L`}
          </p>
        </div>
        <p className="text-right text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.usage.averageWeek')}
          <br />
          {average === null ? '—' : `${formatNumber(average)} L`}
        </p>
      </div>
    </div>
  );
}
