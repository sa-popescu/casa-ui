/**
 * The first section of the Consumption page: the building administration
 * account, with what is owed and when, the meter and the payments.
 */
import { Building2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { hasBuildingAccountReading } from '../../../services/consumptionReadings';
import type { BuildingAccountData } from '../../../services/consumptionTypes';
import { formatMonetaryAmount, formatPortalDate, formatPortalMonth } from '../consumptionFormat';
import { Figure } from '../parts/Figure';
import { SectionShell } from '../parts/SectionShell';
import { BuildingIdentityLine } from './BuildingIdentityLine';
import { BuildingMeterPanel } from './BuildingMeterPanel';
import { BuildingPaymentsPanel } from './BuildingPaymentsPanel';

/**
 * Section 1. The building administration account, which is how utilities reach
 * a Romanian apartment: a monthly charge and a meter index sent to the
 * association, not a live gauge.
 */
export function BuildingAccountSection({ building }: { building: BuildingAccountData }) {
  const { t, formatNumber, formatDate } = useI18n();

  const hasReadings = hasBuildingAccountReading(building);
  const outstanding = building.outstandingAmount;
  const isSettled = outstanding !== null && outstanding.value === 0;

  return (
    <SectionShell
      icon={<Building2 size={20} aria-hidden="true" />}
      title={t('consumption.building.title')}
      subtitle={t('consumption.building.subtitle')}
    >
      {!hasReadings ? (
        <p className="rounded-xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-5 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.building.empty')}
        </p>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:grid-cols-3 sm:gap-6 sm:p-5">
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
            <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4">
              <Figure
                label={t('consumption.building.oldestUnpaidMonth')}
                value={formatPortalMonth(formatDate, building.oldestUnpaidMonth)}
              />
            </div>
          ) : null}

          <BuildingMeterPanel building={building} />

          <BuildingPaymentsPanel payments={building.payments} />

          <BuildingIdentityLine building={building} />
        </div>
      )}
    </SectionShell>
  );
}
