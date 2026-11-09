/**
 * The Consumption page: the energy insights from Home Assistant's statistics,
 * then the building account, the measuring plugs and what is not measured
 * here. This entry only wires the hooks and lays out the parts it draws from
 * ./consumption; it is loaded lazily by the main board.
 */
import {
  EnergyInsightsSection,
  type EnergyInsightsSectionProps,
} from '../components/consumption/EnergyInsightsSection';
import type { ConsumptionCardId, ConsumptionDashboardData } from '../services/consumptionTypes';
import { cn } from '../utils/cn';
import { AppliancePowerSection } from './consumption/appliances/AppliancePowerSection';
import { BuildingAccountSection } from './consumption/building/BuildingAccountSection';
import { AbsentMetersSection } from './consumption/missing/AbsentMetersSection';
import { ConsumptionHeader } from './consumption/page/ConsumptionHeader';
import { ConsumptionLoadingPanel } from './consumption/page/ConsumptionLoadingPanel';
import { ConsumptionSetupPanel } from './consumption/page/ConsumptionSetupPanel';
import { useConsumptionOverviewRoute } from './consumption/page/useConsumptionOverviewRoute';
import { useConsumptionPageModel } from './consumption/page/useConsumptionPageModel';

type Props = {
  embedded?: boolean;
  suppressBrowserNavigation?: boolean;
  navigationRoute?: string;
  data?: ConsumptionDashboardData;
  /** True until Home Assistant's states have arrived: nothing can be read yet. */
  isLoading?: boolean;
  isEditMode?: boolean;
  compactEditMode?: boolean;
  selectedCardId?: ConsumptionCardId | null;
  onSelectCard?: (cardId: ConsumptionCardId) => void;
  onDetailViewChange?: (isDetailView: boolean) => void;
  /** Opens the consumption entity editor. Absent when the viewer cannot edit. */
  onOpenConfiguration?: () => void;
  /** Home Assistant's statistics for totals, costs and unusual use. Absent: no energy section. */
  energy?: EnergyInsightsSectionProps;
};

export function ConsumptionDashboardPage({
  embedded,
  suppressBrowserNavigation = false,
  data,
  isLoading = false,
  compactEditMode = false,
  selectedCardId = null,
  onSelectCard,
  onDetailViewChange,
  onOpenConfiguration,
  energy,
}: Props) {
  useConsumptionOverviewRoute({ onDetailViewChange, suppressBrowserNavigation });
  const {
    dashboardData,
    reopenEditorSheet,
    openConfiguration,
    hasAnyReading,
    showLoading,
    smartInsight,
    smartInsightVisual,
  } = useConsumptionPageModel({ data, isLoading, compactEditMode, onSelectCard, onOpenConfiguration });

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden text-[color:var(--ui-text-primary)]',
        embedded ? '' : 'min-h-screen',
      )}
    >
      <div className="relative z-10 h-full min-h-0">
        <div className="dashboard-page-scroll">
          <div className="flex min-h-full flex-col">
            <ConsumptionHeader
              smartInsight={smartInsight}
              smartInsightVisual={smartInsightVisual}
              reopenEditorSheet={reopenEditorSheet}
              selectedCardId={selectedCardId}
              hasAnyReading={hasAnyReading}
            />

            {energy ? (
              <div className="mt-6 w-full max-w-[1280px] sm:mt-7">
                <EnergyInsightsSection {...energy} />
              </div>
            ) : null}

            {showLoading ? (
              <ConsumptionLoadingPanel />
            ) : hasAnyReading ? (
              <div className="mt-6 w-full max-w-[1280px] space-y-4 sm:mt-7 sm:space-y-6">
                {dashboardData.building === null ? null : (
                  <BuildingAccountSection building={dashboardData.building} />
                )}
                <AppliancePowerSection appliances={dashboardData.appliances} />
                <AbsentMetersSection onOpenConfiguration={openConfiguration} />
              </div>
            ) : (
              <ConsumptionSetupPanel onOpenConfiguration={openConfiguration} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ConsumptionDashboardPage;
