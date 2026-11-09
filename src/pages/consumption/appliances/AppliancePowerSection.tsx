/**
 * The second section of the Consumption page: the plugs that measure power,
 * ranked by what they draw right now.
 */
import { Bolt } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { hasApplianceReading } from '../../../services/consumptionReadings';
import type { MeasuredApplianceReading } from '../../../services/consumptionTypes';
import { SectionShell } from '../parts/SectionShell';
import { ApplianceRow } from './ApplianceRow';

/**
 * Section 2. The only live electrical data in the home: individual plugs,
 * ranked by what they are drawing right now. Deliberately not presented as a
 * household total, which nothing here can compute.
 */
export function AppliancePowerSection({ appliances }: { appliances: MeasuredApplianceReading[] }) {
  const { t } = useI18n();
  const measured = appliances.filter(hasApplianceReading);

  return (
    <SectionShell
      icon={<Bolt size={20} aria-hidden="true" />}
      title={t('consumption.appliances.title')}
      subtitle={t('consumption.appliances.subtitle')}
    >
      {measured.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-5 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.appliances.empty')}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-2">
          {measured.map((appliance, index) => (
            <ApplianceRow key={appliance.id} appliance={appliance} rank={index + 1} />
          ))}
        </ul>
      )}
    </SectionShell>
  );
}
