import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityState } from '../../types/ha';
import { ChoiceRow, DetailSection, RangeField, numberAttribute, optionLabel, stringAttribute, stringList } from './DetailParts';
import { BigValue, SelectField } from './DeviceParts';

export type NumberCommands = { onValue: (value: number) => void };
export type SelectCommands = { onOption: (option: string) => void };

// More options than this scroll too far sideways; a picker lists them.
const MAX_OPTION_CHIPS = 10;

function unitText(value: string, unit: string | undefined) {
  if (!unit) return value;
  return unit === '%' ? `${value}%` : `${value} ${unit}`;
}

// An input_number or a device's number: the value, and a slider between the
// entity's own limits in its own steps.
export function NumberDetail({ entity, commands }: { entity: MockEntityState; commands: NumberCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const value = typeof entity.numericValue === 'number' ? entity.numericValue : Number(entity.state);
  const min = numberAttribute(attributes, 'min') ?? 0;
  const max = numberAttribute(attributes, 'max') ?? 100;
  const step = numberAttribute(attributes, 'step') ?? 1;
  const unit = stringAttribute(attributes, 'unit_of_measurement');
  // As many decimals as the step has, so 0.5 steps read "20,5".
  const decimals = Math.min(3, (String(step).split('.')[1] ?? '').length);
  const format = (next: number) => unitText(formatNumber(next, { maximumFractionDigits: decimals }), unit);

  if (!Number.isFinite(value)) return null;
  return (
    <>
      {max > min ? (
        <RangeField
          label={t('detailDevices.detail.value')}
          value={value}
          min={min}
          max={max}
          step={step}
          format={format}
          ends={[format(min), format(max)]}
          onCommit={commands.onValue}
        />
      ) : (
        <BigValue value={formatNumber(value, { maximumFractionDigits: decimals })} unit={unit} />
      )}
    </>
  );
}

// An input_select or a device's select: the options as chips, or a picker when
// there are many.
export function SelectDetail({ entityId, entity, commands }: { entityId: string; entity: MockEntityState; commands: SelectCommands }) {
  const { t } = useI18n();
  const options = stringList(entity.rawAttributes?.options);
  // A helper's options are the owner's own words; an integration's are keys.
  const labelOf = entityId.startsWith('select.') ? (value: string) => optionLabel(value, t) : (value: string) => value;
  const choices = options.map((option) => ({ value: option, label: labelOf(option) }));
  const label = t('detailDevices.detail.option');
  const choose = (option: string) => {
    if (option !== entity.state) commands.onOption(option);
  };

  if (choices.length === 0) return null;
  return (
    <DetailSection title={label}>
      {choices.length <= MAX_OPTION_CHIPS ? (
        <ChoiceRow label={label} options={choices} value={entity.state} onChange={choose} />
      ) : (
        <SelectField label={label} value={entity.state} options={choices} onChange={choose} />
      )}
    </DetailSection>
  );
}
