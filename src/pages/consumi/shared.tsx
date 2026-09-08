import React from 'react';
import { FlaskConical } from 'lucide-react';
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

/** Short weekday names, Monday first, as used by the weekly consumption charts. */
export const WEEKDAY_LABEL_KEYS: readonly TranslationKey[] = [
  'consumption.weekday.mon',
  'consumption.weekday.tue',
  'consumption.weekday.wed',
  'consumption.weekday.thu',
  'consumption.weekday.fri',
  'consumption.weekday.sat',
  'consumption.weekday.sun',
];

/** Short month names, January first, as used by the yearly gas chart. */
export const MONTH_LABEL_KEYS: readonly TranslationKey[] = [
  'consumption.month.jan',
  'consumption.month.feb',
  'consumption.month.mar',
  'consumption.month.apr',
  'consumption.month.may',
  'consumption.month.jun',
  'consumption.month.jul',
  'consumption.month.aug',
  'consumption.month.sep',
  'consumption.month.oct',
  'consumption.month.nov',
  'consumption.month.dec',
];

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
        trailing={(
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--ui-text-secondary)]">
            <FlaskConical size={13} />
            <span className="hidden sm:inline">{t('consumption.betaPreview')}</span>
            <span className="sm:hidden">{t('consumption.betaShort')}</span>
          </span>
        )}
      />

      <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4 sm:px-6 sm:pb-6 sm:pt-6 lg:px-8 lg:pb-8">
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

export function buildSeries(length: number, base: number, amplitude: number, phase = 0) {
  return Array.from({ length }, (_, index) => {
    const progress = length <= 1 ? 0 : index / (length - 1);
    const waveA = Math.sin(progress * Math.PI * 2 + phase) * amplitude;
    const waveB = Math.cos(progress * Math.PI * 3 + phase * 0.7) * amplitude * 0.35;
    return Math.max(0, Math.round((base + waveA + waveB) * 10) / 10);
  });
}
