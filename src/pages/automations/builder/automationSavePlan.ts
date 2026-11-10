/**
 * What saving the builder's draft means, worked out before anything is sent:
 * the checks on the draft, in the order their messages are shown, then the
 * automation config for Home Assistant and the record the builder keeps.
 * Pure, so it can be read and tested without the page.
 */
import type { HaAutomation } from '../automationEntries';
import type {
  ActionOption,
  BuilderRecord,
  ConditionLogic,
  ConditionOption,
  EventOption,
  Translate,
} from '../automationTypes';
import {
  createHaSafeId,
  toHaAction,
  toHaCondition,
  toHaDurationFromSeconds,
  toHaTrigger,
} from '../ha/haAutomationPayload';
import { buildTitle } from '../records/automationTitle';
import { isValidTimeValue } from './timeValue';

// The draft once a trigger and an action have been picked.
export type SavableDraft = {
  event: EventOption;
  action: ActionOption;
  conditions: ConditionOption[];
  conditionLogic: ConditionLogic;
  showCondition: boolean;
  automationName: string;
  eventTime: string;
  eventPersistenceSeconds: number;
  conditionPersistenceSeconds: number;
  actionDelaySeconds: number;
};

export type AutomationSavePlan = {
  title: string;
  haConfigId: string;
  manualEventType: string | null;
  effectiveEventTime: string | null;
  normalizedEventPersistence: number;
  effectiveConditionPersistence: number;
  normalizedActionDelay: number;
  // The automation config as Home Assistant's config route takes it.
  payload: Record<string, unknown>;
};

/**
 * Either the message of the first check the draft fails, or everything the
 * save needs. `currentRecord` is the record being edited, if any: its config
 * id and manual event type are kept, so Home Assistant updates the automation
 * it already has.
 */
export function planAutomationSave(
  draft: SavableDraft,
  currentRecord: BuilderRecord | null,
  t: Translate,
): { error: string } | { plan: AutomationSavePlan } {
  const { event, action, conditions, conditionLogic, showCondition, automationName, eventTime } = draft;
  const actionConfig = toHaAction(action);

  if (showCondition && conditions.length === 0) {
    return { error: t('automations.error.conditionRequired') };
  }
  if (!actionConfig) {
    return { error: t('automations.error.invalidAction') };
  }

  const normalizedEventPersistence = Math.max(
    0,
    Number.parseInt(String(draft.eventPersistenceSeconds ?? 0), 10) || 0,
  );
  const normalizedConditionPersistence = Math.max(
    0,
    Number.parseInt(String(draft.conditionPersistenceSeconds ?? 0), 10) || 0,
  );
  const normalizedActionDelay = Math.max(
    0,
    Number.parseInt(String(draft.actionDelaySeconds ?? 0), 10) || 0,
  );

  const effectiveEventTime =
    event.triggerType === 'time'
      ? eventTime.trim() || event.defaultTime || '19:00'
      : null;

  if (event.triggerType === 'time' && !isValidTimeValue(effectiveEventTime)) {
    return { error: t('automations.error.invalidTime') };
  }

  const title =
    automationName.trim() ||
    buildTitle({
      event,
      eventTime: effectiveEventTime,
      conditions,
      conditionLogic,
      action,
      showCondition,
    }, t);
  const haConfigId = currentRecord?.haConfigId ?? createHaSafeId(title);
  const manualEventType =
    event.triggerType === 'manual_event'
      ? currentRecord?.manualEventType ?? `ha_dashboard_manual_${haConfigId}`
      : null;
  const trigger = toHaTrigger(event, {
    timeAt: effectiveEventTime ?? undefined,
    manualEventType: manualEventType ?? undefined,
    persistenceSeconds: normalizedEventPersistence,
  });

  if (!trigger) {
    return { error: t('automations.error.invalidEvent') };
  }

  const selectedConditions = showCondition ? conditions : [];
  const effectiveConditionPersistence = showCondition
    ? normalizedConditionPersistence
    : 0;
  const mappedConditions = selectedConditions.map((item) =>
    toHaCondition(item, { persistenceSeconds: effectiveConditionPersistence }),
  );
  if (showCondition && mappedConditions.some((item) => !item)) {
    return { error: t('automations.error.invalidConditions') };
  }

  const payloadConditions = !showCondition
    ? []
    : conditionLogic === 'or'
      ? [{ condition: 'or', conditions: mappedConditions }]
      : mappedConditions;

  const actionSequence: Record<string, unknown>[] = [];
  const delayDuration = toHaDurationFromSeconds(normalizedActionDelay);
  if (delayDuration) {
    actionSequence.push({ delay: delayDuration });
  }
  actionSequence.push(actionConfig);

  const payload = {
    id: haConfigId,
    alias: title,
    // Stored inside the Home Assistant automation config, so it must not
    // depend on the locale the author happened to be using.
    description: 'Created from the Casa UI dashboard builder',
    trigger: [trigger],
    condition: payloadConditions,
    action: actionSequence,
    mode: 'single',
  };

  return {
    plan: {
      title,
      haConfigId,
      manualEventType,
      effectiveEventTime,
      normalizedEventPersistence,
      effectiveConditionPersistence,
      normalizedActionDelay,
      payload,
    },
  };
}

/**
 * The record the builder keeps for a saved automation.
 * The definition only. Whether the automation is on and when it last
 * ran is read from Home Assistant's live states, never stored.
 */
export function createBuilderRecord(
  draft: SavableDraft,
  plan: AutomationSavePlan,
  context: {
    now: number;
    editingId: string | null;
    currentRecord: BuilderRecord | null;
    // The Home Assistant automation this record belongs to, when it is known.
    linked: HaAutomation | null;
  },
): BuilderRecord {
  const { event, action, conditions, conditionLogic, showCondition } = draft;
  const { now, editingId, currentRecord, linked } = context;
  return {
    id: editingId ?? `aut-${now}-${Math.round(Math.random() * 10000)}`,
    name: plan.title,
    event,
    conditions: showCondition ? conditions : [],
    condition: showCondition ? conditions[0] ?? null : null,
    conditionLogic,
    action,
    showCondition,
    updatedAt: now,
    createdAt: currentRecord?.createdAt ?? now,
    eventTime: plan.effectiveEventTime,
    eventPersistenceSeconds: plan.normalizedEventPersistence,
    conditionPersistenceSeconds: plan.effectiveConditionPersistence,
    actionDelaySeconds: plan.normalizedActionDelay,
    manualEventType: plan.manualEventType,
    haConfigId: plan.haConfigId,
    linkedHaEntityId: linked?.entityId ?? currentRecord?.linkedHaEntityId ?? null,
  };
}
