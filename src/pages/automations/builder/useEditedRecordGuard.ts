/**
 * Closes the builder when the record it is editing is no longer in the list
 * (deleted here, on another device, or pruned).
 */
import React from 'react';
import type { AutomationRecord } from '../automationRecordsStore';

export function useEditedRecordGuard({
  editingId,
  savedAutomations,
  onRecordGone,
}: {
  editingId: string | null;
  savedAutomations: readonly AutomationRecord[];
  // Empties the draft and closes the sheet.
  onRecordGone: () => void;
}) {
  React.useEffect(() => {
    if (!editingId) {
      return;
    }
    const stillExists = savedAutomations.some((record) => record.id === editingId);
    if (!stillExists) {
      onRecordGone();
    }
  }, [editingId, onRecordGone, savedAutomations]);
}
