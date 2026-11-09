/**
 * The meter part of the building account: the previous and new index sent to
 * the association, the reading window and whether the portal confirmed a
 * reading for this cycle.
 */
import { CalendarClock, Gauge } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { BuildingAccountData } from '../../../services/consumptionTypes';
import { cn } from '../../../utils/cn';
import { formatMeasurement, formatPortalDate } from '../consumptionFormat';
import { Figure } from '../parts/Figure';

export function BuildingMeterPanel({ building }: { building: BuildingAccountData }) {
  const { t, formatNumber, formatDate } = useI18n();

  const hasMeterIndex = building.previousMeterIndex !== null || building.newMeterIndex !== null;
  const hasReadingWindow = building.meterReadingOpensOn !== null && building.meterReadingClosesOn !== null;

  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:p-5">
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
  );
}
