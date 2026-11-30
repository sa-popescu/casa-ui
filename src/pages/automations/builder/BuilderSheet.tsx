/**
 * The builder in its sheet over the list: the draft wired to the panel that
 * draws it. Changing a field also clears the last save error, so a message
 * never outlives the thing it was about.
 */
import React from 'react';
import { Sparkles } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import BuilderPanel from '../BuilderPanel';
import type { EventOption } from '../automationTypes';
import { buildNarrativePreview } from './narrativePreview';
import type { BuilderDraftState } from './useBuilderDraft';

export function BuilderSheet({
  draft,
  canSave,
  onSave,
  connected,
  isSaving,
  writeBlockedReason,
}: {
  draft: BuilderDraftState;
  canSave: boolean;
  onSave: () => void;
  connected: boolean;
  isSaving: boolean;
  writeBlockedReason: string | null;
}) {
  const { t } = useI18n();
  const {
    event,
    actions,
    conditions,
    conditionLogic,
    showCondition,
    automationName,
    eventTime,
    eventPersistenceSeconds,
    conditionPersistenceSeconds,
    editingId,
    builderError,
    isBuilderOpen,
    setActiveMenu,
    setAutomationName,
    setEventTime,
    setConditionLogic,
    setEventPersistenceSeconds,
    setConditionPersistenceSeconds,
    setBuilderError,
    resetBuilder,
    closeBuilder,
    openConditionMenuAt,
    addCondition,
    removeConditionAt,
    updateConditionAt,
    updateActionAt,
    openActionMenuAt,
    addAction,
    removeActionAt,
    clearConditions,
    cancelEdit,
  } = draft;

  const narrativePreview = React.useMemo(
    () =>
      buildNarrativePreview(
        {
          event,
          eventTime,
          eventPersistenceSeconds,
          conditions,
          conditionLogic,
          conditionPersistenceSeconds,
          showCondition,
          actions,
        },
        t,
      ),
    [
      actions,
      conditionLogic,
      conditionPersistenceSeconds,
      conditions,
      event,
      eventPersistenceSeconds,
      eventTime,
      showCondition,
      t,
    ],
  );

  return (
    <DetailSheet
      open={isBuilderOpen}
      onClose={closeBuilder}
      title={editingId ? t('automations.builder.editTitle') : t('automations.newAutomation')}
      icon={Sparkles}
      tone="cool"
      closeLabel={t('automations.builder.close')}
    >
      <BuilderPanel
        automationName={automationName}
        onAutomationNameChange={(value: string) => {
          setAutomationName(value);
          setBuilderError(null);
        }}
        event={event}
        eventTime={eventTime}
        onEventTimeChange={(value: string) => {
          setEventTime(value);
          setBuilderError(null);
        }}
        conditions={conditions}
        conditionLogic={conditionLogic}
        onConditionLogicChange={(value: string) => setConditionLogic(value === 'or' ? 'or' : 'and')}
        onOpenConditionMenuAt={openConditionMenuAt}
        onAddCondition={addCondition}
        onRemoveCondition={removeConditionAt}
        onConditionChange={updateConditionAt}
        onEventChange={(value: EventOption) => {
          draft.setEvent(value);
          setBuilderError(null);
        }}
        actions={actions}
        onActionChange={updateActionAt}
        onOpenActionMenuAt={openActionMenuAt}
        onAddAction={addAction}
        onRemoveAction={removeActionAt}
        onClearConditions={clearConditions}
        showCondition={showCondition}
        onOpenEventMenu={() => setActiveMenu('event')}
        onShowCondition={addCondition}
        eventPersistenceSeconds={eventPersistenceSeconds}
        onEventPersistenceSecondsChange={(value: number) => {
          setEventPersistenceSeconds(value);
          setBuilderError(null);
        }}
        conditionPersistenceSeconds={conditionPersistenceSeconds}
        onConditionPersistenceSecondsChange={(value: number) => {
          setConditionPersistenceSeconds(value);
          setBuilderError(null);
        }}
        canSave={canSave}
        onSave={onSave}
        onReset={resetBuilder}
        editingId={editingId}
        onCancelEdit={cancelEdit}
        connected={connected}
        isSaving={isSaving}
        saveError={builderError}
        writeBlockedReason={writeBlockedReason}
        narrativePreview={narrativePreview}
      />
    </DetailSheet>
  );
}
