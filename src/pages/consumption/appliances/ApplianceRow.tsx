/**
 * One measuring plug in the appliance ranking: its rank, its name, what it
 * draws now and what it used today and this month.
 */
import { Plug } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MeasuredApplianceReading } from '../../../services/consumptionTypes';
import { formatMeasurement } from '../consumptionFormat';
import { Figure } from '../parts/Figure';

export function ApplianceRow({ appliance, rank }: { appliance: MeasuredApplianceReading; rank: number }) {
  const { t, formatNumber } = useI18n();
  const hasEnergyCounter = appliance.todayEnergy !== null || appliance.monthEnergy !== null;

  return (
    <li className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4">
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

      {/* On a phone the live power takes a line of its own, so a four-digit
          reading is never cut; today and this month share the next one. */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
        <Figure
          label={t('consumption.appliances.power')}
          value={formatMeasurement(formatNumber, appliance.power)}
          emphasis
          className="col-span-2 sm:col-span-1"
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
