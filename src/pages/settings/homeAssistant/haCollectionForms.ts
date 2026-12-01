// The fields of each kind of item on the Home Assistant pages, as the form
// draws them. The same fields the panel bridge lets through
// (src/services/haCollectionsProtocol.ts).

import type { TranslationKey } from '../../../i18n/translations';
import type { HaCollection, HaHelperCollection } from '../../../services/haCollectionsProtocol';
import type { HaFormField } from './HaItemForm';

const NAME: HaFormField = { key: 'name', kind: 'name', label: 'haSettings.form.name', required: true };
const ICON: HaFormField = { key: 'icon', kind: 'icon', label: 'haSettings.form.icon', hint: 'haSettings.form.iconHint' };
const RESTORE: HaFormField = { key: 'restore', kind: 'bool', label: 'haSettings.form.restore' };

export const HELPER_KIND_LABELS: Record<HaHelperCollection, TranslationKey> = {
  input_boolean: 'haSettings.helpers.kind.input_boolean',
  input_button: 'haSettings.helpers.kind.input_button',
  input_number: 'haSettings.helpers.kind.input_number',
  input_select: 'haSettings.helpers.kind.input_select',
  input_text: 'haSettings.helpers.kind.input_text',
  input_datetime: 'haSettings.helpers.kind.input_datetime',
  counter: 'haSettings.helpers.kind.counter',
  timer: 'haSettings.helpers.kind.timer',
};

export function collectionFields(collection: Exclude<HaCollection, 'person'>, t: (key: TranslationKey) => string): HaFormField[] {
  switch (collection) {
    case 'input_boolean':
      return [NAME, ICON, { key: 'initial', kind: 'bool', label: 'haSettings.form.initialOn' }];
    case 'input_button':
      return [NAME, ICON];
    case 'input_number':
      return [
        NAME,
        ICON,
        { key: 'min', kind: 'number', label: 'haSettings.form.min', required: true },
        { key: 'max', kind: 'number', label: 'haSettings.form.max', required: true },
        { key: 'step', kind: 'number', label: 'haSettings.form.step' },
        { key: 'unit_of_measurement', kind: 'text', label: 'haSettings.form.unit' },
        {
          key: 'mode',
          kind: 'choice',
          label: 'haSettings.form.display',
          choices: [
            { value: 'slider', label: t('haSettings.form.slider') },
            { value: 'box', label: t('haSettings.form.box') },
          ],
        },
      ];
    case 'input_select':
      return [NAME, ICON, { key: 'options', kind: 'lines', label: 'haSettings.form.options', required: true, hint: 'haSettings.form.optionsHint' }];
    case 'input_text':
      return [
        NAME,
        ICON,
        { key: 'min', kind: 'int', label: 'haSettings.form.minLength' },
        { key: 'max', kind: 'int', label: 'haSettings.form.maxLength' },
        { key: 'pattern', kind: 'text', label: 'haSettings.form.pattern' },
        {
          key: 'mode',
          kind: 'choice',
          label: 'haSettings.form.display',
          choices: [
            { value: 'text', label: t('haSettings.form.text') },
            { value: 'password', label: t('haSettings.form.password') },
          ],
        },
      ];
    case 'input_datetime':
      return [
        NAME,
        ICON,
        { key: 'has_date', kind: 'bool', label: 'haSettings.form.hasDate' },
        { key: 'has_time', kind: 'bool', label: 'haSettings.form.hasTime' },
      ];
    case 'counter':
      return [
        NAME,
        ICON,
        { key: 'initial', kind: 'int', label: 'haSettings.form.initialValue' },
        { key: 'minimum', kind: 'intOrNull', label: 'haSettings.form.min' },
        { key: 'maximum', kind: 'intOrNull', label: 'haSettings.form.max' },
        { key: 'step', kind: 'int', label: 'haSettings.form.step' },
        RESTORE,
      ];
    case 'timer':
      return [NAME, ICON, { key: 'duration', kind: 'duration', label: 'haSettings.form.duration', hint: 'haSettings.form.durationHint' }, RESTORE];
    case 'zone':
      return [
        NAME,
        ICON,
        { key: 'latitude', kind: 'number', label: 'haSettings.form.latitude', required: true },
        { key: 'longitude', kind: 'number', label: 'haSettings.form.longitude', required: true },
        { key: 'radius', kind: 'number', label: 'haSettings.form.radius' },
        { key: 'passive', kind: 'bool', label: 'haSettings.form.passive' },
      ];
    default:
      return [NAME];
  }
}

export function personFields(users: ReadonlyArray<{ value: string; label: string }>, trackers: ReadonlyArray<{ value: string; label: string }>): HaFormField[] {
  return [
    NAME,
    { key: 'user_id', kind: 'choice', label: 'haSettings.form.user', nullable: true, choices: users, hint: 'haSettings.form.userHint' },
    { key: 'device_trackers', kind: 'multi', label: 'haSettings.form.trackers', choices: trackers, hint: 'haSettings.form.trackersHint' },
  ];
}
