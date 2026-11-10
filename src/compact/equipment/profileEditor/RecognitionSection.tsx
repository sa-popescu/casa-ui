import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceCondition, ProfileMatch } from '../profiles/profileTypes';
import { ConditionRow, newCondition, useConditionText } from './ConditionEditor';
import type { HouseOptions } from './editorModel';
import { RowActions } from './editorParts';

/**
 * How a profile recognises its appliances. The shape is fixed, so there is
 * no "and/or" to choose: every requirement must hold, and a requirement is
 * met by any one of its conditions. Under "More", hints that make a device
 * more likely this kind (used when two profiles fit), and what rules it out.
 */

const STRENGTHS = [
  { weight: 100, key: 'equipment.types.strength.weak' },
  { weight: 200, key: 'equipment.types.strength.medium' },
  { weight: 400, key: 'equipment.types.strength.strong' },
] as const;

type Props = { match: ProfileMatch; options: HouseOptions; onChange: (match: ProfileMatch) => void };

const replaced = <T,>(list: readonly T[], index: number, value: T) => list.map((item, position) => (position === index ? value : item));
const without = <T,>(list: readonly T[], index: number) => list.filter((_, position) => position !== index);

export function RecognitionSection({ match, options, onChange }: Props) {
  const { t } = useI18n();
  const says = useConditionText();
  const signals = match.signals ?? [];
  const excludes = match.exclude ?? [];
  const setGroup = (index: number, group: DeviceCondition[]) => onChange({ ...match, require: replaced(match.require, index, group) });
  const setSignals = (next: typeof signals) => {
    const { signals: _signals, ...rest } = match;
    onChange(next.length > 0 ? { ...rest, signals: next } : rest);
  };
  const setExcludes = (next: DeviceCondition[]) => {
    const { exclude: _exclude, ...rest } = match;
    onChange(next.length > 0 ? { ...rest, exclude: next } : rest);
  };
  const summary = [
    match.require.map((group) => group.map(says).join(t('equipment.types.says.or'))).join(t('equipment.types.says.and')),
    excludes.length > 0 ? t('equipment.types.says.unless', { what: excludes.map(says).join(t('equipment.types.says.or')) }) : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <p className="cx-pe-summary">{t('equipment.types.recognition.summary', { rules: summary || '…' })}</p>
      <h3 className="cx-pe-subtitle">{t('equipment.types.recognition.all')}</h3>
      {match.require.map((group, groupIndex) => (
        <fieldset key={groupIndex} className="cx-pe-group">
          <legend>
            {t('equipment.types.recognition.requirement', { number: groupIndex + 1 })}
            {group.length > 1 ? <small>{t('equipment.types.recognition.anyOf')}</small> : null}
          </legend>
          {group.map((condition, index) => (
            <ConditionRow
              key={index}
              condition={condition}
              options={options}
              onChange={(next) => setGroup(groupIndex, replaced(group, index, next))}
              actions={
                <RowActions
                  name={says(condition)}
                  index={index}
                  count={group.length}
                  onRemove={
                    group.length > 1
                      ? () => setGroup(groupIndex, without(group, index))
                      : match.require.length > 1
                        ? () => onChange({ ...match, require: without(match.require, groupIndex) })
                        : undefined
                  }
                />
              }
            />
          ))}
          <button type="button" className="ui-button cx-pe-add" onClick={() => setGroup(groupIndex, [...group, newCondition(options)])}>
            <Plus size={15} aria-hidden="true" />
            {t('equipment.types.recognition.addAlternative')}
          </button>
        </fieldset>
      ))}
      <button type="button" className="ui-button cx-pe-add" onClick={() => onChange({ ...match, require: [...match.require, [newCondition(options)]] })}>
        <Plus size={15} aria-hidden="true" />
        {t('equipment.types.recognition.addRequirement')}
      </button>

      <details className="cx-eq-details">
        <summary>{t('equipment.types.recognition.more', { count: signals.length + excludes.length })}</summary>
        <div>
          <h3 className="cx-pe-subtitle">{t('equipment.types.recognition.signals')}</h3>
          <p className="cx-pe-hint">{t('equipment.types.recognition.signalsHint')}</p>
          {signals.map((signal, index) => (
            <ConditionRow
              key={index}
              condition={signal.when}
              options={options}
              onChange={(when) => setSignals(replaced(signals, index, { ...signal, when }))}
              actions={
                <>
                  <select
                    className="cx-pe-input"
                    aria-label={t('equipment.types.strength.label')}
                    value={signal.weight}
                    onChange={(event) => setSignals(replaced(signals, index, { ...signal, weight: Number(event.target.value) }))}
                  >
                    {STRENGTHS.map((strength) => (
                      <option key={strength.weight} value={strength.weight}>{t(strength.key)}</option>
                    ))}
                    {STRENGTHS.some((strength) => strength.weight === signal.weight) ? null : <option value={signal.weight}>{signal.weight}</option>}
                  </select>
                  <RowActions name={says(signal.when)} index={index} count={signals.length} onRemove={() => setSignals(without(signals, index))} />
                </>
              }
            />
          ))}
          <button type="button" className="ui-button cx-pe-add" onClick={() => setSignals([...signals, { when: newCondition(options), weight: 200 }])}>
            <Plus size={15} aria-hidden="true" />
            {t('equipment.types.recognition.addSignal')}
          </button>

          <h3 className="cx-pe-subtitle">{t('equipment.types.recognition.never')}</h3>
          {excludes.map((condition, index) => (
            <ConditionRow
              key={index}
              condition={condition}
              options={options}
              onChange={(next) => setExcludes(replaced(excludes, index, next))}
              actions={<RowActions name={says(condition)} index={index} count={excludes.length} onRemove={() => setExcludes(without(excludes, index))} />}
            />
          ))}
          <button type="button" className="ui-button cx-pe-add" onClick={() => setExcludes([...excludes, newCondition(options)])}>
            <Plus size={15} aria-hidden="true" />
            {t('equipment.types.recognition.addNever')}
          </button>
        </div>
      </details>
    </>
  );
}
