/**
 * The sentence the builder shows while an automation is being composed
 * ("when X, for N seconds, if Y, after N seconds do Z"), with a prompt in
 * place of each part not picked yet.
 */
import type {
  ActionOption,
  ConditionLogic,
  ConditionOption,
  EventOption,
  Translate,
} from '../automationTypes';
import { sentencePart } from '../records/automationTitle';
import { isValidTimeValue } from './timeValue';

export function buildNarrativePreview(
  {
    event,
    eventTime,
    eventPersistenceSeconds,
    conditions,
    conditionLogic,
    conditionPersistenceSeconds,
    showCondition,
    action,
    actionDelaySeconds,
  }: {
    event: EventOption | null;
    eventTime: string;
    eventPersistenceSeconds: number;
    conditions: ConditionOption[];
    conditionLogic: ConditionLogic;
    conditionPersistenceSeconds: number;
    showCondition: boolean;
    action: ActionOption | null;
    actionDelaySeconds: number;
  },
  t: Translate,
) {
  const eventText = event
    ? event.triggerType === 'time' && isValidTimeValue(eventTime)
      ? t('automations.preview.eventAtTime', { label: event.label, time: eventTime })
      : event.label
    : t('automations.preview.selectEvent');

  const eventPersistenceText =
    eventPersistenceSeconds > 0
      ? t('automations.preview.persistence', { seconds: eventPersistenceSeconds })
      : '';

  const selectedConditions = showCondition ? conditions : [];
  const conditionText =
    showCondition && selectedConditions.length > 0
      ? t('automations.preview.condition', {
          conditions: selectedConditions
            .map((item) => sentencePart(item) || t('automations.preview.selectCondition'))
            .join(
              t(
                conditionLogic === 'or'
                  ? 'automations.logic.joinOr'
                  : 'automations.logic.joinAnd',
              ),
            ),
          validity:
            conditionPersistenceSeconds > 0
              ? t('automations.preview.conditionValidity', {
                  seconds: conditionPersistenceSeconds,
                })
              : '',
        })
      : '';

  const actionText = action ? sentencePart(action) : t('automations.preview.selectAction');
  const delayText =
    actionDelaySeconds > 0
      ? t('automations.preview.delay', { seconds: actionDelaySeconds })
      : '';

  return t('automations.preview.sentence', {
    event: eventText,
    persistence: eventPersistenceText,
    condition: conditionText,
    delay: delayText,
    action: actionText,
  });
}
