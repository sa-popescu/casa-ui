// One entity of an appliance in a plain row: a switch, a lock, a number, a
// choice, a button or a reading, by its domain.
import { Switch } from '../../../../components/compact';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { HaEntityState } from '../../../../types/ha';
import { ChoiceRow, optionLabel } from '../../../detail/DetailParts';
import type { ApplianceEntity } from '../applianceModel';
import { ActionButton, ControlRow } from './controlRows';
import { isSensitive, listAttr } from './entityValues';
import { NumberControl } from './NumberControl';
import { useReading } from './readings';
import type { RunService } from './runService';

/** One entity in a plain row, its control chosen by its domain. */
export function EntityRow({
  entity,
  state,
  run,
  description,
  optionName,
}: {
  entity: ApplianceEntity;
  state: HaEntityState | undefined;
  run: RunService;
  description?: string;
  // How a select's option is named; options that are entity ids read better as their names.
  optionName?: (option: string) => string;
}) {
  const { t } = useI18n();
  const nameOf = optionName ?? ((option: string) => optionLabel(option, t));
  const reading = useReading();
  const unavailable = !state || state.state === 'unavailable';
  const id = { entity_id: entity.entityId };
  switch (entity.domain) {
    case 'switch':
    case 'input_boolean':
    case 'light':
    case 'siren': {
      const domain = entity.domain;
      return (
        <ControlRow title={entity.label} description={description}>
          <Switch
            checked={state?.state === 'on'}
            disabled={unavailable}
            label={entity.label}
            onChange={(on) => void run(domain, on ? 'turn_on' : 'turn_off', id)}
          />
        </ControlRow>
      );
    }
    case 'lock':
      return (
        <ControlRow title={entity.label} description={description ?? t(state?.state === 'locked' ? 'equipment.lock.locked' : 'equipment.lock.unlocked')}>
          <Switch
            checked={state?.state === 'locked'}
            disabled={unavailable}
            label={entity.label}
            onChange={(locked) => void run('lock', locked ? 'lock' : 'unlock', id)}
          />
        </ControlRow>
      );
    case 'number':
      return <NumberControl entity={entity} state={state} run={run} description={description} />;
    case 'select':
    case 'input_select': {
      const options = listAttr(state, 'options');
      const domain = entity.domain;
      const choose = (option: string) => void run(domain, 'select_option', { ...id, option });
      return (
        <ControlRow title={entity.label} description={description} stacked={options.length <= 8}>
          {options.length <= 8 ? (
            <ChoiceRow
              label={entity.label}
              options={options.map((option) => ({ value: option, label: nameOf(option) }))}
              value={state?.state}
              onChange={choose}
            />
          ) : (
            <select
              className="ui-input h-11 rounded-xl px-3 text-sm"
              value={state?.state ?? ''}
              disabled={unavailable}
              aria-label={entity.label}
              onChange={(event) => choose(event.target.value)}
            >
              {options.map((option) => (
                <option key={option} value={option}>{nameOf(option)}</option>
              ))}
            </select>
          )}
        </ControlRow>
      );
    }
    case 'button':
    case 'input_button':
      return (
        <ControlRow title={entity.label} description={description}>
          <ActionButton
            label={t('equipment.button.press')}
            disabled={unavailable}
            confirmText={isSensitive(entity) ? t('equipment.confirm.button', { name: entity.label }) : undefined}
            onRun={() => void run(entity.domain, 'press', id)}
          />
        </ControlRow>
      );
    default:
      return <ControlRow title={entity.label} description={description} value={reading(entity, state)} />;
  }
}
