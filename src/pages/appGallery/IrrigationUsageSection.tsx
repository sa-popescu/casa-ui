// The consumption section: the water meter's history for the chosen period
// and the figures drawn from it.

import { m } from 'framer-motion';
import IrrigationConsumptionPage from '../../components/apps/irrigation/IrrigationConsumptionPage';
import type { IrrigationConsumptionPeriod } from '../../components/apps/irrigation/irrigationConsumptionModel';
import type { IrrigationConsumptionSummary } from '../../components/apps/irrigation/irrigationConsumptionSummary';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import type { IrrigationConsumptionHistory } from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { cardVariants } from './irrigationMotion';

export function IrrigationUsageSection({
  activeWorkspaceSection,
  canConfigureApps,
  consumptionPeriod,
  onPeriodChange,
  consumptionHistory,
  summary,
  onSectionChange,
}: {
  activeWorkspaceSection: IrrigationSection;
  canConfigureApps: boolean;
  consumptionPeriod: IrrigationConsumptionPeriod;
  onPeriodChange: (period: IrrigationConsumptionPeriod) => void;
  consumptionHistory: IrrigationConsumptionHistory;
  summary: IrrigationConsumptionSummary;
  onSectionChange: (sectionId: string) => void;
}) {
  return (
        <m.section
          id="irrigation-usage"
          variants={cardVariants}
          className={`scroll-mt-5 ${activeWorkspaceSection !== 'usage' ? 'hidden' : ''} xl:col-span-12`}
        >
          <IrrigationConsumptionPage
            period={consumptionPeriod}
            onPeriodChange={onPeriodChange}
            status={consumptionHistory.status}
            totalLiters={summary.consumptionTotalLiters}
            dailyAverageLiters={summary.consumptionDailyAverageLiters}
            comparisonPct={summary.consumptionComparisonPct}
            points={consumptionHistory.points}
            zones={summary.consumptionZoneBreakdown}
            configuredZones={summary.configuredZonesCount}
            plannedMinutes={summary.plannedWeeklyMinutes}
            dataSourceLabel={summary.consumptionDataSourceLabel}
            isRefreshing={Boolean(consumptionHistory.isRefreshing)}
            isStale={Boolean(consumptionHistory.isStale)}
            updatedAt={consumptionHistory.updatedAt}
            isEstimatedBreakdown={summary.consumptionTotalLiters !== null}
            onOpenSettings={canConfigureApps ? () => onSectionChange('configuration') : undefined}
            onManageZones={canConfigureApps ? () => onSectionChange('zonesManagement') : undefined}
          />
        </m.section>
  );
}
