/**
 * What each of the builder's three pickers lists, from the live Home
 * Assistant states, with the picker's title.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  createActionOptions,
  createConditionOptions,
  createEventOptions,
} from '../options/entityOptions';
import { createThresholdConditionOptions, createThresholdEventOptions } from '../options/numericOptions';
import { createScheduleConditionTemplates } from '../options/scheduleConditions';
import { createTemplateEvents, withTemplates } from '../options/templateEvents';

export function useBuilderOptions(haStates: HaEntityStateMap) {
  const { t, locale } = useI18n();

  const eventOptions = React.useMemo(
    () =>
      withTemplates(
        [
          ...createEventOptions(haStates, t, locale),
          ...createThresholdEventOptions(haStates, t, locale),
        ],
        createTemplateEvents(t),
        'tpl-event',
      ),
    [haStates, locale, t],
  );
  // Conditions add the clock (a window of the day, days of the week) to the
  // entities. Actions have no templates: they can only ever name an entity
  // this home actually has, so the live registry is the whole list.
  const conditionOptions = React.useMemo(
    () => [
      ...createConditionOptions(haStates, t, locale),
      ...createThresholdConditionOptions(haStates, t, locale),
      ...createScheduleConditionTemplates(t, locale),
    ],
    [haStates, locale, t],
  );
  const actionOptions = React.useMemo(
    () => createActionOptions(haStates, t, locale),
    [haStates, locale, t],
  );

  const menuMap = React.useMemo(
    () => ({
      event: { title: t('automations.menu.selectEvent'), options: eventOptions },
      condition: { title: t('automations.menu.selectCondition'), options: conditionOptions },
      action: { title: t('automations.menu.selectAction'), options: actionOptions },
    }),
    [actionOptions, conditionOptions, eventOptions, t],
  );

  return menuMap;
}
