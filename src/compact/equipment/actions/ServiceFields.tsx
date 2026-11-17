import { useI18n } from '../../../i18n/I18nProvider';
import type { ActionData } from '../profiles/profileTypes';
import { Field } from '../profileEditor/editorParts';
import type { ServiceField } from './actionModel';

/**
 * The fields of the service an action calls, as Home Assistant describes
 * them: a number with its limits, yes or no, a choice from a list, text.
 * There is no free JSON: a field Casa UI cannot fill in (a time, a colour)
 * says so, and a service that needs one is better called through a script.
 * An empty field is left out of the data.
 */

type Props = { fields: readonly ServiceField[]; data: ActionData | undefined; onChange: (data: ActionData | undefined) => void };

export function ServiceFields({ fields, data, onChange }: Props) {
  const { t } = useI18n();
  const set = (key: string, value: string | number | boolean | undefined) => {
    const next: ActionData = { ...data };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };

  if (fields.length === 0) return <p className="cx-pe-hint">{t('equipment.actions.edit.noFields')}</p>;

  return (
    <div className="cx-pe-grid">
      {fields.map((field) => {
        const label = `${field.name ?? field.key}${field.required ? ' *' : ''}`;
        const value = data?.[field.key];
        const { input } = field;
        if (input.kind === 'unsupported') {
          return (
            <div key={field.key} className="cx-pe-field">
              <span className="cx-pe-field__label">{label}</span>
              <p className={field.required ? 'cx-eq-warning' : 'cx-pe-hint'}>
                {t(field.required ? 'equipment.actions.edit.unsupportedRequired' : 'equipment.actions.edit.unsupported')}
              </p>
            </div>
          );
        }
        const limits =
          input.kind === 'number' && (input.min !== undefined || input.max !== undefined)
            ? t('equipment.actions.edit.between', { min: input.min ?? '…', max: input.max ?? '…' })
            : undefined;
        const hint = [limits, field.description].filter(Boolean).join(' · ') || undefined;
        return (
          <Field key={field.key} label={label} hint={hint}>
            {(id) => {
              if (input.kind === 'number') {
                return (
                  <input
                    id={id}
                    className="cx-pe-input"
                    type="number"
                    inputMode="decimal"
                    min={input.min}
                    max={input.max}
                    step={input.step ?? 'any'}
                    value={typeof value === 'number' ? value : ''}
                    onChange={(event) => {
                      const number = event.target.value.trim() === '' ? Number.NaN : Number(event.target.value);
                      set(field.key, Number.isFinite(number) ? number : undefined);
                    }}
                  />
                );
              }
              if (input.kind === 'boolean' || input.kind === 'choice') {
                const options = input.kind === 'boolean' ? ['true', 'false'] : input.options;
                const shown = value === undefined ? '' : String(value);
                return (
                  <select
                    id={id}
                    className="cx-pe-input"
                    value={shown}
                    onChange={(event) => {
                      const picked = event.target.value;
                      if (picked === '') set(field.key, undefined);
                      else set(field.key, input.kind === 'boolean' ? picked === 'true' : picked);
                    }}
                  >
                    <option value="">{t('equipment.actions.edit.notSent')}</option>
                    {options.map((option) => (
                      <option key={option} value={option}>
                        {input.kind === 'boolean' ? t(option === 'true' ? 'equipment.actions.edit.yes' : 'equipment.actions.edit.no') : option}
                      </option>
                    ))}
                  </select>
                );
              }
              return (
                <input
                  id={id}
                  className="cx-pe-input"
                  maxLength={200}
                  value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
                  onChange={(event) => set(field.key, event.target.value === '' ? undefined : event.target.value)}
                />
              );
            }}
          </Field>
        );
      })}
    </div>
  );
}
