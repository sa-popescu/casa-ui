import React from 'react';
import NestedPageHeader from '../../components/ui/NestedPageHeader';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';

export type IntervalKey = '24H' | '7G' | '30G';

/**
 * The interval keys stay stable across locales because they are also used as
 * state identifiers; only the label shown on the pill is translated.
 */
const INTERVAL_LABEL_KEYS: Record<IntervalKey, TranslationKey> = {
  '24H': 'consumption.interval.24h',
  '7G': 'consumption.interval.7d',
  '30G': 'consumption.interval.30d',
};

export function DetailScaffold({
  title,
  onBack,
  left,
  right,
}: {
  title: string;
  onBack: () => void;
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  const { t } = useI18n();
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  return (
    <div ref={scrollContainerRef} className="h-full w-full overflow-y-auto">
      <NestedPageHeader
        title={title}
        subtitle={t('consumption.detail.subtitle')}
        backLabel={t('navigation.consumption')}
        backAriaLabel={t('consumption.detail.backAria')}
        onBack={onBack}
        scrollContainerRef={scrollContainerRef}
      />

      <div className="px-4 pb-[calc(var(--app-safe-bottom)+1.25rem)] pt-4 sm:px-6 sm:pb-6 sm:pt-6 lg:px-8 lg:pb-8">
        <div className="grid min-h-0 grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12 xl:gap-8">
          <div className="liquid-glass-card relative flex min-h-[24rem] items-center justify-center overflow-hidden p-3 sm:min-h-[32rem] sm:p-6 lg:p-8 xl:col-span-7 xl:min-h-0">
            {left}
          </div>

          <div className="flex flex-col gap-4 overflow-visible pr-0 sm:gap-6 xl:col-span-5 xl:pr-1">
            {right}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ChartCard({
  title,
  controls,
  children,
}: {
  title: string;
  controls?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="liquid-glass-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium uppercase tracking-[0.14em] text-[color:var(--ui-text-tertiary)]">{title}</p>
        {controls}
      </div>
      <div className="h-48 min-h-48 min-w-0 sm:h-56">{children}</div>
    </div>
  );
}

export function IntervalPills({
  value,
  onChange,
}: {
  value: IntervalKey;
  onChange: (value: IntervalKey) => void;
}) {
  const { t } = useI18n();
  const options: IntervalKey[] = ['24H', '7G', '30G'];
  return (
    <div className="flex rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-0.5">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={`rounded-full px-3 py-1 text-xs transition-all ${
            value === option
              ? 'bg-[color:var(--ui-bg-elevated)] font-medium text-[color:var(--ui-text-primary)] shadow-sm backdrop-blur-md'
              : 'text-[color:var(--ui-text-tertiary)] hover:text-[color:var(--ui-text-primary)]'
          }`}
        >
          {t(INTERVAL_LABEL_KEYS[option])}
        </button>
      ))}
    </div>
  );
}

type TooltipPayload = {
  name?: string;
  value?: string | number;
  color?: string;
};

export function PremiumTooltip({
  active,
  payload,
  label,
  suffix = '',
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string | number;
  suffix?: string;
}) {
  const { t } = useI18n();

  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="liquid-glass-card rounded-xl px-3 py-2 text-sm text-[color:var(--ui-text-primary)]">
      {label !== undefined ? <p className="mb-1 text-xs text-[color:var(--ui-text-secondary)]">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((item, index) => (
          <div key={`${item.name ?? 'value'}-${index}`} className="flex items-center justify-between gap-4">
            <span className="text-[color:var(--ui-text-secondary)]">{item.name ?? t('consumption.tooltip.value')}</span>
            <span className="font-semibold text-[color:var(--ui-text-primary)]">
              {item.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Placeholder for a chart with nothing to draw. The dashboard reads live entity
 * states only, so no series has any history behind it yet; saying that is the
 * honest alternative to plotting a generated curve.
 */
export function ChartEmptyState({ messageKey }: { messageKey?: TranslationKey }) {
  const { t } = useI18n();
  return (
    <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 text-center">
      <p className="max-w-[22rem] text-xs leading-relaxed text-[color:var(--ui-text-secondary)] sm:text-sm">
        {t(messageKey ?? 'consumption.chart.noHistory')}
      </p>
    </div>
  );
}
