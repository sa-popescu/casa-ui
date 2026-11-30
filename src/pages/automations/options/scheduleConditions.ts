/**
 * The conditions that check the clock rather than an entity: a window of the
 * day ("between 22:00 and 06:00") and days of the week ("on workdays"). Their
 * values are edited in the builder, so their label and phrase are written
 * again from the values each time one changes.
 */
import type { ConditionOption, Translate } from '../automationTypes';
import { lowerFirst } from './entityText';

// Home Assistant's day keys, Monday first.
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const WORKDAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
const WEEKEND: Weekday[] = ['sat', 'sun'];

// 1 January 2024 was a Monday: day i of WEEKDAYS is 1 + i January 2024.
export function weekdayName(day: string, locale: string, width: 'long' | 'short' = 'long') {
  const index = WEEKDAYS.indexOf(day as Weekday);
  if (index < 0) return day;
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(
    Date.UTC(2024, 0, 1 + index),
  );
}

export function normalizeWeekdays(value: unknown): Weekday[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set(value.filter((day): day is Weekday => WEEKDAYS.includes(day as Weekday)));
  return WEEKDAYS.filter((day) => picked.has(day));
}

function sameDays(first: readonly string[], second: readonly string[]) {
  return first.length === second.length && first.every((day, index) => day === second[index]);
}

/** The label and phrase of a schedule condition, from its current values. */
export function describeScheduleCondition(
  option: ConditionOption,
  t: Translate,
  locale: string,
): { label: string; phrase: string } {
  if (option.conditionType === 'time') {
    const label = t('automations.condition.timeWindow', {
      after: option.after ?? '',
      before: option.before ?? '',
    });
    return { label, phrase: lowerFirst(label, locale) };
  }
  const days = normalizeWeekdays(option.weekdays);
  let label: string;
  if (sameDays(days, WORKDAYS)) {
    label = t('automations.condition.workdays');
  } else if (sameDays(days, WEEKEND)) {
    label = t('automations.condition.weekend');
  } else if (days.length === WEEKDAYS.length) {
    label = t('automations.condition.everyDay');
  } else {
    label = t('automations.condition.weekdays', {
      days: days.map((day) => weekdayName(day, locale)).join(', '),
    });
  }
  return { label, phrase: lowerFirst(label, locale) };
}

/** A schedule condition with new values, its label written again. */
export function withScheduleValues(
  option: ConditionOption,
  patch: Pick<ConditionOption, 'after' | 'before' | 'weekdays'>,
  t: Translate,
  locale: string,
): ConditionOption {
  const next = { ...option, ...patch };
  return { ...next, ...describeScheduleCondition(next, t, locale) };
}

export function isScheduleCondition(option: ConditionOption | null | undefined) {
  return option?.conditionType === 'time' || option?.conditionType === 'weekday';
}

export function createScheduleConditionTemplates(t: Translate, locale: string): ConditionOption[] {
  const base = {
    icon: 'Clock3',
    source: 'template',
    group: t('automations.group.schedule'),
  };
  const templates: ConditionOption[] = [
    {
      ...base,
      id: 'tpl-condition-time',
      label: '',
      description: t('automations.template.timeWindow.description'),
      keywords: t('automations.template.timeWindow.keywords'),
      conditionType: 'time',
      after: '22:00',
      before: '06:00',
    },
    {
      ...base,
      id: 'tpl-condition-workdays',
      label: '',
      description: t('automations.template.workdays.description'),
      keywords: t('automations.template.workdays.keywords'),
      conditionType: 'weekday',
      weekdays: [...WORKDAYS],
    },
    {
      ...base,
      id: 'tpl-condition-weekend',
      label: '',
      description: t('automations.template.weekend.description'),
      keywords: t('automations.template.weekend.keywords'),
      conditionType: 'weekday',
      weekdays: [...WEEKEND],
    },
  ];
  return templates.map((option) => ({ ...option, ...describeScheduleCondition(option, t, locale) }));
}
