/**
 * What a row of the list can do: switch its automation on or off, run it, and
 * delete it, with the row that is busy and the error shown above the list.
 */
import React from 'react';
import type { HaServiceCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../../i18n/I18nProvider';
import type { AutomationRecord } from '../automationRecordsStore';
import type { BuilderEntry, BuilderRecord } from '../automationTypes';
import { toErrorMessage } from '../page/errorMessage';

export function useAutomationListActions({
  connected,
  onCallService,
  savedAutomations,
  canWriteAutomations,
  writeBlockedReason,
  deleteAutomationConfigOnHa,
  updateRecords,
  editingId,
  onEditedRecordDeleted,
}: {
  connected: boolean;
  onCallService: HaServiceCaller | undefined;
  savedAutomations: BuilderRecord[];
  canWriteAutomations: boolean;
  writeBlockedReason: string | null;
  deleteAutomationConfigOnHa: (configId: string) => Promise<void>;
  updateRecords: (updater: (current: AutomationRecord[]) => AutomationRecord[]) => void;
  // The record open in the builder, and what empties and closes the builder
  // when that very record is deleted.
  editingId: string | null;
  onEditedRecordDeleted: () => void;
}) {
  const { t } = useI18n();
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);

  const deleteAutomation = React.useCallback(
    async (automationId: string) => {
      const target = savedAutomations.find((record) => record.id === automationId);
      if (!target) {
        return;
      }
      if (target.haConfigId && !canWriteAutomations) {
        setListError(writeBlockedReason ?? t('automations.error.writeChannelUnavailable'));
        return;
      }

      setListError(null);
      setDeletingId(automationId);

      try {
        if (target.haConfigId) {
          // The config view removes the entity from the registry in its own
          // post-write hook, so the record goes only after HA confirmed.
          await deleteAutomationConfigOnHa(target.haConfigId);
        }

        updateRecords((current) => current.filter((record) => record.id !== automationId));
        if (editingId === automationId) {
          onEditedRecordDeleted();
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.deleteFallback')));
      } finally {
        setDeletingId(null);
      }
    },
    [
      canWriteAutomations,
      deleteAutomationConfigOnHa,
      editingId,
      onEditedRecordDeleted,
      savedAutomations,
      t,
      updateRecords,
      writeBlockedReason,
    ],
  );

  // Nothing is written locally here on purpose. The service call either lands
  // and the next state snapshot moves the switch, or it does not and the
  // switch never claimed otherwise.
  const toggleAutomation = React.useCallback(
    async (entry: BuilderEntry) => {
      if (!connected || !onCallService || !entry.ha) {
        return;
      }
      setBusyKey(entry.key);
      setListError(null);
      try {
        const ok = await onCallService(
          'automation',
          entry.ha.state === 'on' ? 'turn_off' : 'turn_on',
          { entity_id: entry.ha.entityId },
        );
        if (!ok) {
          setListError(t('automations.error.toggleFailed'));
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.toggleFailed')));
      } finally {
        setBusyKey(null);
      }
    },
    [connected, onCallService, t],
  );

  // Every automation is run the same way, manual event trigger included:
  // automation.trigger executes the automation itself and honours its
  // conditions. The last run time then comes from the entity, measured, rather
  // than from the moment this button was pressed.
  const runAutomation = React.useCallback(
    async (entry: BuilderEntry) => {
      if (!connected || !onCallService) {
        return;
      }
      if (!entry.ha) {
        setListError(t('automations.error.entityNotReady'));
        return;
      }

      setBusyKey(entry.key);
      setListError(null);
      try {
        const ok = await onCallService('automation', 'trigger', {
          entity_id: entry.ha.entityId,
          skip_condition: false,
        });
        if (!ok) {
          setListError(t('automations.error.runFallback'));
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.runFallback')));
      } finally {
        setBusyKey(null);
      }
    },
    [connected, onCallService, t],
  );

  return {
    busyKey,
    deletingId,
    listError,
    setListError,
    deleteAutomation,
    toggleAutomation,
    runAutomation,
  };
}
