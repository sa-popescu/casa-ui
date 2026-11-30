/**
 * How a builder record reads in the list: its sentence ("when X, if Y, do
 * Z"), used as its name when the author gave none, and a date for "last run".
 */
import { recordActions } from '../automationTypes';
import type { ActionOption, ConditionOption, EventOption, Translate } from '../automationTypes';

// What a sentence is made of: a saved record, or the draft being composed.
export type TitleSource = {
  event: EventOption;
  eventTime?: string | null;
  conditions?: (ConditionOption | null | undefined)[];
  condition?: ConditionOption | null;
  conditionLogic?: string;
  // The first action (on its own, a record from before there could be
  // several), or every action in `actions`.
  action?: ActionOption;
  actions?: ActionOption[];
  actionDelaySeconds?: number;
  showCondition?: boolean;
};

// How an option reads inside a sentence: its phrase, or, for options saved
// before phrases existed, its label.
export function sentencePart(option: { label?: string; phrase?: string } | null | undefined) {
  const phrase = typeof option?.phrase === 'string' ? option.phrase.trim() : '';
  return phrase || option?.label || '';
}

// Every action of a record in one phrase: "turn on the light and close the
// blinds". Delays are left to the builder's own sentence; a title stays short.
function actionsText(record: TitleSource, t: Translate) {
  return recordActions(record)
    .map((item) => sentencePart(item))
    .filter(Boolean)
    .join(t('automations.logic.joinAnd'));
}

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
    .map((item) => sentencePart(item))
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
      action: actionsText(record, t),
    });
  }

  return t('automations.summary.withoutCondition', {
    event: eventText,
    action: actionsText(record, t),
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
