import React from 'react';
import { motion } from 'framer-motion';
import {
  Bolt,
  Building2,
  CalendarClock,
  Droplets,
  Flame,
  Gauge,
  Plug,
  Receipt,
  Users,
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  EMPTY_CONSUMPTION_DATA,
  hasAnyConsumptionReading,
  hasApplianceReading,
  hasBuildingAccountReading,
  type BuildingAccountData,
  type ConsumptionCardId,
  type ConsumptionDashboardData,
  type MeasuredApplianceReading,
  type Measurement,
  type MonetaryAmount,
} from '../hooks/useConsumptionConfig';
import { useI18n } from '../i18n/I18nProvider';
import type { TranslationKey } from '../i18n/translations';

type Translate = ReturnType<typeof useI18n>['t'];
type NumberFormatter = ReturnType<typeof useI18n>['formatNumber'];
type DateFormatter = ReturnType<typeof useI18n>['formatDate'];

type Props = {
  embedded?: boolean;
  suppressBrowserNavigation?: boolean;
  navigationRoute?: string;
  data?: ConsumptionDashboardData;
  isEditMode?: boolean;
  compactEditMode?: boolean;
  selectedCardId?: ConsumptionCardId | null;
  onSelectCard?: (cardId: ConsumptionCardId) => void;
  onDetailViewChange?: (isDetailView: boolean) => void;
  /** Opens the consumption entity editor. Absent when the viewer cannot edit. */
  onOpenConfiguration?: () => void;
};

/** Shown wherever a reading is missing, so an empty slot stays visibly empty. */
const EMPTY_VALUE = '—';

type SmartInsightStatus = 'setup' | 'live';

const SMART_INSIGHT_VISUALS: Record<
  SmartInsightStatus,
  { accent: string; labelKey: TranslationKey; dotClassName: string }
> = {
  setup: {
    accent: '#64D2FF',
    labelKey: 'consumption.insight.status.setup',
    dotClassName: 'bg-[#64D2FF] glow-active-blue',
  },
  live: {
    accent: '#32D74B',
    labelKey: 'consumption.insight.status.live',
    dotClassName: 'bg-[#32D74B] glow-active-green',
  },
};

function cn(...values: Array<string | false | null | undefined>) {
  return twMerge(clsx(values));
}

/**
 * The four per-utility detail routes were built around solar, grid, water and
 * gas series this home has none of. They are gone, so an old bookmark is sent
 * back to the overview instead of rendering a chromeless empty page.
 */
function isConsumptionDetailHref(href: string) {
  try {
    const parsed = new URL(href, 'http://dashboard.local');
    const pathSegments = parsed.pathname.toLowerCase().split('/').filter(Boolean);
    const consumiIndex = pathSegments.indexOf('consumi');
    return consumiIndex >= 0 && pathSegments.length > consumiIndex + 1;
  } catch {
    return false;
  }
}

function resolveOverviewRoute(href: string) {
  try {
    const parsed = new URL(href, 'http://dashboard.local');
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const consumiIndex = pathSegments.findIndex((segment) => segment.toLowerCase() === 'consumi');
    if (consumiIndex >= 0) {
      return `/${pathSegments.slice(0, consumiIndex + 1).join('/')}`;
    }
  } catch {
    return '/consumi';
  }
  return '/consumi';
}

/**
 * Formats a measurement with the unit and precision the entity itself reports.
 * Neither is assumed: a plug that says mA is shown in mA.
 */
function formatMeasurement(formatNumber: NumberFormatter, measurement: Measurement | null) {
  if (measurement === null) {
    return EMPTY_VALUE;
  }
  const formatted = formatNumber(measurement.value, {
    minimumFractionDigits: measurement.precision,
    maximumFractionDigits: measurement.precision,
  });
  return measurement.unit ? `${formatted} ${measurement.unit}` : formatted;
}

/** Formats an amount in the currency the portal stated. None is ever inferred. */
function formatMonetaryAmount(formatNumber: NumberFormatter, amount: MonetaryAmount | null) {
  if (amount === null) {
    return EMPTY_VALUE;
  }
  const formatted = formatNumber(amount.value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${amount.currency}`;
}

/**
 * The portal writes plain `YYYY-MM-DD` dates. One that parses is shown in the
 * viewer's locale; anything else is shown exactly as it arrived rather than
 * being reinterpreted.
 */
function formatPortalDate(formatDate: DateFormatter, value: string | null) {
  if (value === null) {
    return EMPTY_VALUE;
  }
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return formatDate(parsed, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** `2026-07` is a billing period, not a day, so it is formatted as a month. */
function formatPortalMonth(formatDate: DateFormatter, value: string | null) {
  if (value === null) {
    return EMPTY_VALUE;
  }
  const parsed = /^\d{4}-\d{2}$/.test(value) ? new Date(`${value}-01T00:00:00`) : null;
  if (parsed === null || Number.isNaN(parsed.getTime())) {
    return value;
  }
  return formatDate(parsed, { year: 'numeric', month: 'long' });
}

function MissingValue() {
  const { t } = useI18n();
  return (
    <span title={t('consumption.value.notMeasured')} aria-label={t('consumption.value.notMeasured')}>
      {EMPTY_VALUE}
    </span>
  );
}

/** A labelled reading. A null value renders the empty marker, never a guess. */
function Figure({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[0.62rem] font-semibold uppercase leading-tight tracking-[0.14em] text-[color:var(--ui-text-tertiary)] sm:text-[0.68rem]">
        {label}
      </p>
      <p
        className={cn(
          'mt-1 truncate font-bold tracking-tight text-[color:var(--ui-text-primary)]',
          emphasis ? 'text-2xl sm:text-4xl' : 'text-base sm:text-xl',
        )}
      >
        {value === EMPTY_VALUE ? <MissingValue /> : value}
      </p>
    </div>
  );
}

function SectionShell({
  icon,
  title,
  subtitle,
  accentClassName,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  accentClassName: string;
  children: React.ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="dashboard-content-surface relative overflow-hidden rounded-[1.35rem] p-4 shadow-[0_12px_30px_var(--ui-shadow-soft)] sm:rounded-[2rem] sm:p-6"
    >
      <div className={cn('pointer-events-none absolute inset-0 opacity-80', accentClassName)} aria-hidden="true" />
      <div className="relative">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[color:var(--ui-text-primary)] sm:text-xl">
              {title}
            </h2>
            <p className="mt-1.5 max-w-[46rem] text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {subtitle}
            </p>
          </div>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </motion.section>
  );
}

/**
 * Section 1. The building administration account, which is how utilities reach
 * a Romanian apartment: a monthly charge and a meter index sent to the
 * association, not a live gauge.
 */
function BuildingAccountSection({ building }: { building: BuildingAccountData }) {
  const { t, formatNumber, formatDate } = useI18n();

  const hasReadings = hasBuildingAccountReading(building);
  const outstanding = building.outstandingAmount;
  const isSettled = outstanding !== null && outstanding.value === 0;

  const identityFigures: Array<{ key: string; label: string; value: string }> = [];
  if (building.clientCode !== null) {
    identityFigures.push({
      key: 'clientCode',
      label: t('consumption.building.clientCode'),
      value: building.clientCode,
    });
  }
  if (building.apartment !== null) {
    identityFigures.push({
      key: 'apartment',
      label: t('consumption.building.apartment'),
      value: building.apartment,
    });
  }
  if (building.declaredPeople !== null) {
    identityFigures.push({
      key: 'declaredPeople',
      label: t('consumption.building.declaredPeople'),
      value: formatNumber(building.declaredPeople),
    });
  }

  const hasMeterIndex = building.previousMeterIndex !== null || building.newMeterIndex !== null;
  const hasReadingWindow = building.meterReadingOpensOn !== null && building.meterReadingClosesOn !== null;

  return (
    <SectionShell
      icon={<Building2 size={20} aria-hidden="true" />}
      title={t('consumption.building.title')}
      subtitle={t('consumption.building.subtitle')}
      accentClassName="bg-[radial-gradient(circle_at_18%_16%,rgba(56,189,248,0.16)_0%,transparent_62%)]"
    >
      {!hasReadings ? (
        <p className="rounded-2xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-5 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.building.empty')}
        </p>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:grid-cols-3 sm:gap-6 sm:p-5">
            <Figure
              label={t('consumption.building.outstanding')}
              value={
                isSettled ? t('consumption.building.settled') : formatMonetaryAmount(formatNumber, outstanding)
              }
              emphasis
            />
            <Figure
              label={t('consumption.building.dueDate')}
              value={formatPortalDate(formatDate, building.paymentDueDate)}
            />
            <Figure
              label={t('consumption.building.billedMonth')}
              value={formatPortalMonth(formatDate, building.billedMonth)}
            />
          </div>

          {building.oldestUnpaidMonth !== null ? (
            <div className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4">
              <Figure
                label={t('consumption.building.oldestUnpaidMonth')}
                value={formatPortalMonth(formatDate, building.oldestUnpaidMonth)}
              />
            </div>
          ) : null}

          <div className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <Gauge size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
                {t('consumption.building.meter.title')}
              </p>
            </div>

            {hasMeterIndex ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-6">
                <Figure
                  label={t('consumption.building.meter.previous')}
                  value={formatMeasurement(formatNumber, building.previousMeterIndex)}
                />
                <Figure
                  label={t('consumption.building.meter.new')}
                  value={formatMeasurement(formatNumber, building.newMeterIndex)}
                />
              </div>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
                {t('consumption.building.meter.none')}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {hasReadingWindow ? (
                <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] px-3 py-1.5 text-xs text-[color:var(--ui-text-secondary)]">
                  <CalendarClock size={13} aria-hidden="true" />
                  {`${t('consumption.building.meter.window')}: ${t('consumption.building.meter.range', {
                    start: formatPortalDate(formatDate, building.meterReadingOpensOn),
                    end: formatPortalDate(formatDate, building.meterReadingClosesOn),
                  })}`}
                </span>
              ) : null}
              {building.meterReadingSubmitted !== null ? (
                <span
                  className={cn(
                    'inline-flex items-center rounded-full px-3 py-1.5 text-xs font-medium',
                    building.meterReadingSubmitted
                      ? 'bg-[color:color-mix(in_srgb,var(--ui-success)_18%,transparent)] text-[color:var(--ui-success)]'
                      : 'border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] text-[color:var(--ui-text-secondary)]',
                  )}
                >
                  {building.meterReadingSubmitted
                    ? t('consumption.building.meter.submitted')
                    : t('consumption.building.meter.notSubmitted')}
                </span>
              ) : null}
            </div>
          </div>

          <div className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <Receipt size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
                {t('consumption.building.payments.title')}
              </p>
            </div>

            {building.payments.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
                {t('consumption.building.payments.empty')}
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {building.payments.map((payment, index) => (
                  <li
                    key={payment.receiptNumber ?? `payment-${index}`}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[color:var(--ui-text-primary)]">
                        {payment.receiptNumber === null ? (
                          <MissingValue />
                        ) : (
                          t('consumption.building.payments.receipt', { number: payment.receiptNumber })
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-[color:var(--ui-text-tertiary)]">
                        {payment.date === null ? <MissingValue /> : formatPortalDate(formatDate, payment.date)}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-[color:var(--ui-text-primary)]">
                      {payment.amount === null ? (
                        <MissingValue />
                      ) : (
                        formatMonetaryAmount(formatNumber, payment.amount)
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {identityFigures.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1">
              <Users size={14} className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
              {identityFigures.map((item) => (
                <span key={item.key} className="text-xs text-[color:var(--ui-text-tertiary)]">
                  {`${item.label}: `}
                  <span className="font-medium text-[color:var(--ui-text-secondary)]">{item.value}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </SectionShell>
  );
}

function ApplianceRow({ appliance, rank }: { appliance: MeasuredApplianceReading; rank: number }) {
  const { t, formatNumber } = useI18n();
  const hasEnergyCounter = appliance.todayEnergy !== null || appliance.monthEnergy !== null;

  return (
    <li className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] text-xs font-semibold tabular-nums text-[color:var(--ui-text-tertiary)]">
            {formatNumber(rank)}
          </span>
          <p className="min-w-0 truncate text-sm font-medium text-[color:var(--ui-text-primary)] sm:text-base">
            {appliance.name}
          </p>
        </div>
        <Plug size={16} className="mt-1 shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 sm:gap-5">
        <Figure
          label={t('consumption.appliances.power')}
          value={formatMeasurement(formatNumber, appliance.power)}
          emphasis
        />
        <Figure
          label={t('consumption.appliances.today')}
          value={formatMeasurement(formatNumber, appliance.todayEnergy)}
        />
        <Figure
          label={t('consumption.appliances.month')}
          value={formatMeasurement(formatNumber, appliance.monthEnergy)}
        />
      </div>

      {!hasEnergyCounter ? (
        <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
          {t('consumption.appliances.noEnergy')}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Section 2. The only live electrical data in the home: individual plugs,
 * ranked by what they are drawing right now. Deliberately not presented as a
 * household total, which nothing here can compute.
 */
function AppliancePowerSection({ appliances }: { appliances: MeasuredApplianceReading[] }) {
  const { t } = useI18n();
  const measured = appliances.filter(hasApplianceReading);

  return (
    <SectionShell
      icon={<Bolt size={20} aria-hidden="true" />}
      title={t('consumption.appliances.title')}
      subtitle={t('consumption.appliances.subtitle')}
      accentClassName="bg-[radial-gradient(circle_at_20%_18%,rgba(16,185,129,0.16)_0%,transparent_62%)]"
    >
      {measured.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-5 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.appliances.empty')}
        </p>
      ) : (
        <ul className="grid gap-3 sm:gap-4 xl:grid-cols-2">
          {measured.map((appliance, index) => (
            <ApplianceRow key={appliance.id} appliance={appliance} rank={index + 1} />
          ))}
        </ul>
      )}
    </SectionShell>
  );
}

/**
 * Section 3. What a home like this could measure and does not. It names the
 * gaps and points at the configuration; it never implies a number exists.
 */
function AbsentMetersSection({ onOpenConfiguration }: { onOpenConfiguration?: () => void }) {
  const { t } = useI18n();

  const items: Array<{ key: TranslationKey; icon: React.ReactNode }> = [
    { key: 'consumption.missing.wholeHome', icon: <Bolt size={17} /> },
    { key: 'consumption.missing.gas', icon: <Flame size={17} /> },
    { key: 'consumption.missing.water', icon: <Droplets size={17} /> },
  ];

  return (
    <SectionShell
      icon={<Gauge size={20} aria-hidden="true" />}
      title={t('consumption.missing.title')}
      subtitle={t('consumption.missing.description')}
      accentClassName="bg-[radial-gradient(circle_at_22%_18%,rgba(148,163,184,0.14)_0%,transparent_62%)]"
    >
      <ul className="grid gap-2.5 sm:grid-cols-3">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex items-center gap-2.5 rounded-2xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3.5 py-3 text-sm text-[color:var(--ui-text-secondary)]"
          >
            <span className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true">
              {item.icon}
            </span>
            <span className="min-w-0">{t(item.key)}</span>
          </li>
        ))}
      </ul>

      {onOpenConfiguration ? (
        <button
          type="button"
          onClick={onOpenConfiguration}
          className="glass-button mt-5 rounded-xl px-4 py-2.5 text-sm font-medium text-[color:var(--ui-text-primary)] transition-colors"
        >
          {t('consumption.missing.action')}
        </button>
      ) : null}
      <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
        {t('consumption.missing.hint')}
      </p>
    </SectionShell>
  );
}

/**
 * Shown when not a single configured entity reports a value. It replaces the
 * three sections so the page never fills an unconfigured installation with
 * numbers.
 */
function ConsumptionSetupPanel({ onOpenConfiguration }: { onOpenConfiguration?: () => void }) {
  const { t } = useI18n();

  const items: Array<{ key: TranslationKey; icon: React.ReactNode }> = [
    { key: 'consumption.setup.building', icon: <Building2 size={18} /> },
    { key: 'consumption.setup.appliances', icon: <Plug size={18} /> },
  ];

  return (
    <section className="mt-6 w-full max-w-[1280px]">
      <div className="dashboard-content-surface rounded-[1.35rem] p-5 shadow-[0_12px_30px_var(--ui-shadow-soft)] sm:rounded-[2rem] sm:p-7">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Plug size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[color:var(--ui-text-primary)] sm:text-xl">
              {t('consumption.setup.title')}
            </h2>
            <p className="mt-1.5 max-w-[46rem] text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {t('consumption.setup.description')}
            </p>
          </div>
        </div>

        <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-2.5 rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3.5 py-3 text-sm text-[color:var(--ui-text-secondary)]"
            >
              <span className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true">
                {item.icon}
              </span>
              <span className="min-w-0">{t(item.key)}</span>
            </li>
          ))}
        </ul>

        {onOpenConfiguration ? (
          <button
            type="button"
            onClick={onOpenConfiguration}
            className="glass-button mt-5 rounded-xl px-4 py-2.5 text-sm font-medium text-[color:var(--ui-text-primary)] transition-colors"
          >
            {t('consumption.setup.action')}
          </button>
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
          {t('consumption.setup.hint')}
        </p>
      </div>
    </section>
  );
}

/**
 * The banner only ever restates what the entities report. Without readings it
 * says so and points at the setup, and it never raises an alarm: no threshold
 * here could know the supply contract, the tariff or the household baseline.
 */
function resolveSmartInsight(t: Translate, hasAnyReading: boolean) {
  if (!hasAnyReading) {
    return { text: t('consumption.insight.noData'), status: 'setup' as SmartInsightStatus };
  }
  return { text: t('consumption.insight.liveReadings'), status: 'live' as SmartInsightStatus };
}

export function ConsumptionDashboardPage({
  embedded,
  suppressBrowserNavigation = false,
  data,
  onDetailViewChange,
  onOpenConfiguration,
}: Props) {
  const { t } = useI18n();
  const dashboardData = data ?? EMPTY_CONSUMPTION_DATA;

  // The page has no drill-down any more, so the surrounding shell must never
  // stay in its immersive detail layout.
  React.useEffect(() => {
    onDetailViewChange?.(false);
  }, [onDetailViewChange]);

  React.useEffect(() => {
    if (typeof window === 'undefined' || suppressBrowserNavigation) {
      return;
    }
    if (!isConsumptionDetailHref(window.location.href)) {
      return;
    }
    const overviewRoute = resolveOverviewRoute(window.location.href);
    try {
      window.history.replaceState({}, '', overviewRoute);
    } catch (error) {
      // A blocked history write only costs the tidy URL; the overview still
      // renders, so there is nothing to recover from beyond saying so.
      console.warn('Could not rewrite a stale consumption detail URL.', error);
    }
  }, [suppressBrowserNavigation]);

  const hasAnyReading = React.useMemo(() => hasAnyConsumptionReading(dashboardData), [dashboardData]);
  const smartInsight = React.useMemo(() => resolveSmartInsight(t, hasAnyReading), [hasAnyReading, t]);
  const smartInsightVisual = SMART_INSIGHT_VISUALS[smartInsight.status];

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden text-[color:var(--ui-text-primary)]',
        embedded ? '' : 'min-h-screen',
      )}
    >
      <div className="relative z-10 h-full min-h-0">
        <div className="h-full min-h-0 overflow-y-auto px-4 py-4 pb-[calc(var(--app-safe-bottom)+6.25rem)] pt-[calc(var(--app-safe-top)+1rem)] sm:p-6 sm:pb-[calc(var(--app-safe-bottom)+1.5rem)] lg:p-10">
          <div className="flex min-h-full flex-col">
            <header>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="dashboard-page-title">{t('consumption.page.title')}</h1>
              </div>
              <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[color:var(--ui-text-tertiary)] sm:text-sm">
                {t('consumption.page.disclaimer')}
              </p>
              <div className="mt-4 max-w-3xl" aria-live="polite">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span aria-hidden="true" className="relative flex h-3 w-3 shrink-0 items-center justify-center">
                    <span
                      className="absolute inset-0 rounded-full opacity-30 blur-[3px]"
                      style={{ backgroundColor: smartInsightVisual.accent }}
                    />
                    <span className={cn('relative h-1.5 w-1.5 rounded-full', smartInsightVisual.dotClassName)} />
                  </span>
                  <span className="text-[0.68rem] font-semibold uppercase leading-none tracking-[0.18em] text-[color:var(--ui-text-tertiary)]">
                    {t('consumption.page.monitoring')}
                  </span>
                  <span
                    className="h-px w-10 bg-gradient-to-r from-[color:var(--ui-separator)] to-transparent"
                    aria-hidden="true"
                  />
                  <span
                    className="text-[0.68rem] font-semibold uppercase leading-none tracking-[0.18em]"
                    style={{ color: smartInsightVisual.accent }}
                  >
                    {t(smartInsightVisual.labelKey)}
                  </span>
                </div>
                <p className="mt-2 max-w-[46rem] text-sm font-medium leading-relaxed text-[color:var(--ui-text-secondary)] sm:text-[0.95rem]">
                  {smartInsight.text}
                </p>
              </div>
            </header>

            {hasAnyReading ? (
              <div className="mt-6 w-full max-w-[1280px] space-y-4 sm:mt-7 sm:space-y-6">
                {dashboardData.building === null ? null : (
                  <BuildingAccountSection building={dashboardData.building} />
                )}
                <AppliancePowerSection appliances={dashboardData.appliances} />
                <AbsentMetersSection onOpenConfiguration={onOpenConfiguration} />
              </div>
            ) : (
              <ConsumptionSetupPanel onOpenConfiguration={onOpenConfiguration} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ConsumptionDashboardPage;
