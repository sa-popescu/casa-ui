/**
 * The sentence the builder shows while an automation is being composed
 * ("when X, for N seconds, if Y, after N seconds do Z, then W"), with a prompt in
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
    actions,
  }: {
    event: EventOption | null;
    eventTime: string;
    eventPersistenceSeconds: number;
    conditions: ConditionOption[];
    conditionLogic: ConditionLogic;
    conditionPersistenceSeconds: number;
    showCondition: boolean;
    actions: ActionOption[];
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

  const delayOf = (item: ActionOption | undefined) => {
    const seconds = Math.max(0, Number(item?.delaySeconds ?? 0) || 0);
    return seconds > 0 ? t('automations.preview.delay', { seconds }) : '';
  };
  const [first, ...rest] = actions;
  // The first action takes the sentence's own "then"; each next one is added
  // with "then" again, after its own wait.
  const actionText = first
    ? sentencePart(first) +
      rest
        .map((item) =>
          t('automations.preview.nextAction', { delay: delayOf(item), action: sentencePart(item) }),
        )
        .join('')
    : t('automations.preview.selectAction');
  const delayText = delayOf(first);

  return t('automations.preview.sentence', {
    event: eventText,
    persistence: eventPersistenceText,
    condition: conditionText,
    delay: delayText,
    action: actionText,
  });
}
