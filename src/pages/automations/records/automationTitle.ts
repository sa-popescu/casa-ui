/**
 * How a builder record reads in the list: its sentence ("when X, if Y, do
 * Z"), used as its name when the author gave none, and a date for "last run".
 */
import type { ActionOption, ConditionOption, EventOption, Translate } from '../automationTypes';

// What a sentence is made of: a saved record, or the draft being composed.
export type TitleSource = {
  event: EventOption;
  eventTime?: string | null;
  conditions?: (ConditionOption | null | undefined)[];
  condition?: ConditionOption | null;
  conditionLogic?: string;
  action: ActionOption;
  showCondition?: boolean;
};

export function buildTitle(record: TitleSource, t: Translate) {
  const eventText =
    record.event?.triggerType === 'time' && record.eventTime
      ? t('automations.summary.eventAtTime', {
          label: record.event.label,
          time: record.eventTime,
        })
      : record.event.label;
  const conditionsList = Array.isArray(record.conditions)
    ? record.conditions
    : record.condition
      ? [record.condition]
      : [];
  const conditionLabels = conditionsList
    .map((item) => item?.label)
    .filter((item) => typeof item === 'string' && item.trim());

  // One key per sentence shape, so translators never have to glue fragments.
  if (record.showCondition && conditionLabels.length > 0) {
    return t('automations.summary.withCondition', {
      event: eventText,
      conditions: conditionLabels.join(
        t(
          record.conditionLogic === 'or'
            ? 'automations.logic.joinOr'
            : 'automations.logic.joinAnd',
        ),
      ),
      action: record.action.label,
    });
  }

  return t('automations.summary.withoutCondition', {
    event: eventText,
    action: record.action.label,
  });
}

export function formatDate(value: unknown, t: Translate, locale: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return t('automations.never');
  }
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}
