/**
 * Saving the builder's draft: the automation is written to Home Assistant
 * first, and only when that went through is the builder's own record added or
 * replaced. What is written is worked out in `automationSavePlan`.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaAutomation } from '../automationEntries';
import type { AutomationRecord } from '../automationRecordsStore';
import type { BuilderRecord } from '../automationTypes';
import { toErrorMessage } from '../page/errorMessage';
import { createBuilderRecord, planAutomationSave } from './automationSavePlan';
import type { BuilderDraftState } from './useBuilderDraft';

export function useAutomationSave({
  draft,
  savedAutomations,
  haAutomations,
  canWriteAutomations,
  writeBlockedReason,
  saveAutomationConfigOnHa,
  updateRecords,
}: {
  draft: BuilderDraftState;
  savedAutomations: BuilderRecord[];
  haAutomations: HaAutomation[];
  canWriteAutomations: boolean;
  writeBlockedReason: string | null;
  saveAutomationConfigOnHa: (configId: string, payload: Record<string, unknown>) => Promise<void>;
  updateRecords: (updater: (current: AutomationRecord[]) => AutomationRecord[]) => void;
}) {
  const { t } = useI18n();
  const [isSaving, setIsSaving] = React.useState(false);
  const {
    event,
    action,
    conditions,
    conditionLogic,
    showCondition,
    automationName,
    eventTime,
    eventPersistenceSeconds,
    conditionPersistenceSeconds,
    actionDelaySeconds,
    editingId,
    setBuilderError,
    cancelEdit,
  } = draft;

  const saveAutomation = React.useCallback(async () => {
    if (!event || !action || isSaving) {
      return;
    }
    if (!canWriteAutomations) {
      setBuilderError(writeBlockedReason ?? t('automations.error.writeChannelUnavailable'));
      return;
    }

    const now = Date.now();
    const currentRecord =
      editingId && savedAutomations.length > 0
        ? savedAutomations.find((record) => record.id === editingId) ?? null
        : null;

    const savableDraft = {
      event,
      action,
      conditions,
      conditionLogic,
      showCondition,
      automationName,
      eventTime,
      eventPersistenceSeconds,
      conditionPersistenceSeconds,
      actionDelaySeconds,
    };
    const planned = planAutomationSave(savableDraft, currentRecord, t);
    if ('error' in planned) {
      setBuilderError(planned.error);
      return;
    }
    const { plan } = planned;

    setIsSaving(true);
    setBuilderError(null);

    try {
      // Home Assistant reloads the automation itself in the post-write hook of
      // the config view, so no automation.reload service call is needed here.
      await saveAutomationConfigOnHa(plan.haConfigId, plan.payload);

      const linked =
        haAutomations.find((entry) => entry.configId === plan.haConfigId) ??
        (currentRecord?.linkedHaEntityId
          ? haAutomations.find((entry) => entry.entityId === currentRecord.linkedHaEntityId) ?? null
          : null);

      const nextRecord = createBuilderRecord(savableDraft, plan, {
        now,
        editingId,
        currentRecord,
        linked,
      });

      if (editingId) {
        updateRecords((current) =>
          current.map((record) => (record.id === editingId ? nextRecord : record)),
        );
      } else {
        updateRecords((current) => [nextRecord, ...current]);
      }

      // Empties the draft and closes the sheet.
      cancelEdit();
    } catch (error) {
      setBuilderError(toErrorMessage(error, t('automations.error.saveFallback')));
    } finally {
      setIsSaving(false);
    }
  }, [
    action,
    actionDelaySeconds,
    automationName,
    canWriteAutomations,
    cancelEdit,
    conditionLogic,
    conditionPersistenceSeconds,
    conditions,
    editingId,
    event,
    eventPersistenceSeconds,
    eventTime,
    haAutomations,
    isSaving,
    saveAutomationConfigOnHa,
    savedAutomations,
    setBuilderError,
    showCondition,
    t,
    updateRecords,
    writeBlockedReason,
  ]);

  return { isSaving, saveAutomation };
}
