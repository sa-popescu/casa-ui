// The overview's cards under the hero: soil moisture with the coming runs,
// the zones at a glance, and the water used. They stay mounted on the other
// sections, hidden, as they always were.

import { m } from 'framer-motion';
import { IrrigationConsumptionSnapshotCard } from '../../components/apps/irrigation/cards/IrrigationConsumptionSnapshotCard';
import { IrrigationMoistureCard } from '../../components/apps/irrigation/cards/IrrigationMoistureCard';
import { IrrigationScheduleSnapshotCard } from '../../components/apps/irrigation/cards/IrrigationScheduleSnapshotCard';
import type { IrrigationScheduleSnapshotItem } from '../../components/apps/irrigation/cards/IrrigationScheduleSnapshotCard';
import { IrrigationZonesSnapshotCard } from '../../components/apps/irrigation/cards/IrrigationZonesSnapshotCard';
import type { IrrigationOverviewReadings } from '../../components/apps/irrigation/irrigationOverviewReadings';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import type { IrrigationZoneView } from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { cardVariants } from './irrigationMotion';

// No water-usage history is wired to the snapshot sparkline yet; the card
// renders its empty state until real Home Assistant history is passed in.
const NO_WATER_USAGE_BARS: number[] = [];

export function IrrigationOverviewCards({
  activeWorkspaceSection,
  readings,
  zones,
  overviewNextCycleLabel,
  overviewScheduleItems,
  onSectionChange,
}: {
  activeWorkspaceSection: IrrigationSection;
  readings: IrrigationOverviewReadings;
  zones: IrrigationZoneView[];
  overviewNextCycleLabel: string;
  overviewScheduleItems: IrrigationScheduleSnapshotItem[];
  onSectionChange: (sectionId: string) => void;
}) {
  return (
    <>
        <m.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-4`}
        >
          <div className="h-full xl:grid xl:grid-rows-2 xl:gap-5">
            <IrrigationMoistureCard value={readings.moisturePct} description={readings.moistureText} />
            <div className="hidden min-h-0 xl:block">
              <IrrigationScheduleSnapshotCard
                items={overviewScheduleItems}
                onOpen={() => onSectionChange('calendar')}
              />
            </div>
          </div>
        </m.section>

        <m.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-8`}
        >
          <IrrigationZonesSnapshotCard
            zones={zones}
            nextCycleLabel={overviewNextCycleLabel}
            onOpen={() => onSectionChange('zones')}
          />
        </m.section>

        <m.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-4`}
        >
          <IrrigationConsumptionSnapshotCard
            usage={readings.waterUsageLiters}
            average={readings.waterAverageLiters}
            savingsLabel={readings.savingsLabel}
            positiveSavings={readings.isPositiveSavings}
            bars={NO_WATER_USAGE_BARS}
            onOpen={() => onSectionChange('usage')}
          />
        </m.section>
    </>
  );
}
