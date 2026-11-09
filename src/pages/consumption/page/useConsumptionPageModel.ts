/**
 * What the Consumption page derives from its props before drawing anything:
 * the readings to show, whether any exist or are still loading, the status
 * line, and how the configuration is opened from the page.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { EMPTY_CONSUMPTION_DATA, hasAnyConsumptionReading } from '../../../services/consumptionReadings';
import type { ConsumptionCardId, ConsumptionDashboardData } from '../../../services/consumptionTypes';
import { resolveSmartInsight, SMART_INSIGHT_VISUALS } from './smartInsightModel';

export function useConsumptionPageModel({
  data,
  isLoading,
  compactEditMode,
  onSelectCard,
  onOpenConfiguration,
}: {
  data?: ConsumptionDashboardData;
  isLoading: boolean;
  compactEditMode: boolean;
  onSelectCard?: (cardId: ConsumptionCardId) => void;
  onOpenConfiguration?: () => void;
}) {
  const { t } = useI18n();
  const dashboardData = data ?? EMPTY_CONSUMPTION_DATA;
  // On a phone in edit mode the editor is a sheet that opens on a selected
  // card. Once it has been closed, the page's configure buttons reopen it.
  const reopenEditorSheet = compactEditMode && onSelectCard ? () => onSelectCard('building') : undefined;
  const openConfiguration = onOpenConfiguration ?? reopenEditorSheet;

  const hasAnyReading = React.useMemo(() => hasAnyConsumptionReading(dashboardData), [dashboardData]);
  const showLoading = isLoading && !hasAnyReading;
  const smartInsight = React.useMemo(
    () => resolveSmartInsight(t, hasAnyReading, isLoading),
    [hasAnyReading, isLoading, t],
  );
  const smartInsightVisual = SMART_INSIGHT_VISUALS[smartInsight.status];

  return {
    dashboardData,
    reopenEditorSheet,
    openConfiguration,
    hasAnyReading,
    showLoading,
    smartInsight,
    smartInsightVisual,
  };
}
