import { useEffect, useState } from 'react';
import type { ConsumptionCardId } from '../services/consumptionTypes';

export type ConsumptionCardSelectionInput = {
  isConsumptionView: boolean;
  isEditMode: boolean;
  isCompactViewport: boolean;
};

/**
 * Which consumption card the entity editor shows.
 *
 * On wide screens the editor is a sidebar that always shows a card, so one is
 * always selected. On phones and tablets it is a sheet that is open exactly
 * while a card is selected, and the page has no card a person could tap to
 * select one. Starting to edit therefore selects the building account, which
 * opens the sheet; closing the sheet clears the selection and it stays closed
 * until the page's configure button selects a card again.
 */
export function useConsumptionCardSelection({
  isConsumptionView,
  isEditMode,
  isCompactViewport,
}: ConsumptionCardSelectionInput) {
  const [selectedCardId, setSelectedCardId] = useState<ConsumptionCardId | null>('building');
  const isCompactEditing = isConsumptionView && isEditMode && isCompactViewport;

  useEffect(() => {
    if (!isConsumptionView) {
      setSelectedCardId(null);
      return;
    }
    if (isCompactEditing) {
      setSelectedCardId('building');
    }
  }, [isCompactEditing, isConsumptionView]);

  useEffect(() => {
    if (isConsumptionView && !isCompactEditing && !selectedCardId) {
      setSelectedCardId('building');
    }
  }, [isCompactEditing, isConsumptionView, selectedCardId]);

  return [selectedCardId, setSelectedCardId] as const;
}
