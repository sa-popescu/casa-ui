// The overview card with this week's water use; it opens the consumption page.

import { useI18n } from '../../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../../i18n/translations';
import type { UsageCardProps } from './irrigationUsageCardProps';

/** Monday-first weekday initials for the weekly consumption sparkline. */
const WEEKDAY_INITIAL_KEYS: readonly TranslationKey[] = [
  'irrigation.weekday.mon',
  'irrigation.weekday.tue',
  'irrigation.weekday.wed',
  'irrigation.weekday.thu',
  'irrigation.weekday.fri',
  'irrigation.weekday.sat',
  'irrigation.weekday.sun',
];

type ConsumptionSnapshotCardProps = UsageCardProps & {
  onOpen: () => void;
};

export function IrrigationConsumptionSnapshotCard({
  usage,
  average,
  savingsLabel,
  positiveSavings,
  bars,
  onOpen,
}: ConsumptionSnapshotCardProps) {
  const { t, formatNumber } = useI18n();
  // The bars are Monday first; today's stands out when the week is whole.
  const today = bars.length === 7 ? (new Date().getDay() + 6) % 7 : -1;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-[11.5rem] w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.usage.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.week')}</p>
          <p className="mt-1 text-2xl font-semibold tracking-[-0.045em]">
            {usage === null ? '—' : `${formatNumber(usage)} L`}
          </p>
        </div>
        {savingsLabel ? (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${positiveSavings ? 'bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]' : 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'}`}>{savingsLabel}</span>
        ) : null}
      </div>

      {bars.length ? (
        <div className="mt-4 flex min-h-[4rem] flex-1 flex-col" aria-hidden="true">
          <div className="flex min-h-0 flex-1 items-end gap-1.5">
            {bars.map((value, index) => (
              <span key={index} className="block min-w-0 flex-1 rounded-full bg-[color:var(--ui-tone-power-icon-bg)]" style={{ height: `${Math.max(14, value)}%`, opacity: index === today ? 1 : 0.55 }} />
            ))}
          </div>
          <div className="mt-2 hidden grid-cols-7 text-center text-[8px] font-semibold text-[color:var(--ui-text-tertiary)] xl:grid">
            {WEEKDAY_INITIAL_KEYS.map((dayKey) => <span key={dayKey}>{t(dayKey)}</span>)}
          </div>
        </div>
      ) : (
        <div className="mt-4 flex min-h-[4rem] flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.usage.empty')}
        </div>
      )}

      <div className="mt-auto flex items-end justify-between gap-3 pt-3">
        <div>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.averageWeek')}</p>
          <p className="mt-0.5 text-xs font-semibold">
            {average === null ? t('irrigation.usage.noMeter') : `${formatNumber(average)} L`}
          </p>
        </div>
        <span className="text-[10px] font-semibold text-[color:var(--app-workspace-accent)]">{t('irrigation.usage.openDetail')}</span>
      </div>
    </button>
  );
}
