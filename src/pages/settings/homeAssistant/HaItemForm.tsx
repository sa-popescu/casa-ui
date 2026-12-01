// The form for one item Home Assistant keeps in a list (a helper, a zone, a
// person) or for the general settings: one row per field, drawn from a plain
// description, and the values turned back into what Home Assistant takes.

import { useId, useState, type ReactNode } from 'react';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { HaSmallButton } from './HaAdminParts';

export type HaFormFieldKind = 'name' | 'text' | 'icon' | 'number' | 'int' | 'intOrNull' | 'bool' | 'lines' | 'choice' | 'duration' | 'multi';

export type HaFormField = {
  key: string;
  kind: HaFormFieldKind;
  label: TranslationKey;
  required?: boolean;
  /** choice and multi: the values offered, with the words shown for each. */
  choices?: ReadonlyArray<{ value: string; label: string }>;
  /** choice: whether "none" (null) can be chosen. */
  nullable?: boolean;
  hint?: TranslationKey;
};

export type HaFormValues = Record<string, string | boolean | string[]>;

export const HA_INPUT_CLASS = 'ui-input h-11 w-full min-w-0 rounded-xl px-3 text-sm outline-none';

/** What a field shows, from what Home Assistant sent. */
export function formValueOf(field: HaFormField, value: unknown): string | boolean | string[] {
  switch (field.kind) {
    case 'bool':
      return value === true;
    case 'lines':
    case 'multi':
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    case 'duration': {
      if (typeof value === 'string') return value;
      if (typeof value !== 'number' || !Number.isFinite(value)) return '';
      const seconds = Math.max(0, Math.round(value));
      const pad = (part: number) => String(part).padStart(2, '0');
      return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
    }
    case 'choice':
      return typeof value === 'string' ? value : '';
    default:
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value : '';
  }
}

export function initialFormValues(fields: readonly HaFormField[], item: Record<string, unknown> | null): HaFormValues {
  return Object.fromEntries(fields.map((field) => [field.key, formValueOf(field, item?.[field.key])]));
}

/** A form value as Home Assistant takes it; undefined when left empty, null to clear. */
export function payloadValueOf(field: HaFormField, value: string | boolean | string[]): unknown {
  switch (field.kind) {
    case 'bool':
      return value === true;
    case 'lines':
    case 'multi':
      return Array.isArray(value) ? [...new Set(value.map((line) => line.trim()).filter(Boolean))] : [];
    case 'number':
    case 'int':
    case 'intOrNull': {
      const text = String(value).trim().replace(',', '.');
      if (!text) return field.kind === 'intOrNull' ? null : undefined;
      const number = Number(text);
      if (!Number.isFinite(number)) return Number.NaN;
      return field.kind === 'number' ? number : Math.trunc(number);
    }
    case 'choice':
      return value === '' ? (field.nullable ? null : undefined) : value;
    case 'duration': {
      const text = String(value).trim();
      if (!text) return undefined;
      const parts = text.split(':').map((part) => part.padStart(2, '0'));
      while (parts.length < 3) parts.unshift('00');
      return parts.join(':');
    }
    default: {
      const text = String(value).trim();
      return text ? text : undefined;
    }
  }
}

/**
 * The message fields: every filled field for a new item, only the changed
 * ones for an existing one. A field that cannot be read names itself.
 */
export function buildHaPayload(
  fields: readonly HaFormField[],
  values: HaFormValues,
  original: HaFormValues | null,
): { payload: Record<string, unknown> } | { invalid: HaFormField } {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.key] ?? '';
    const converted = payloadValueOf(field, value);
    if (typeof converted === 'number' && Number.isNaN(converted)) return { invalid: field };
    if (field.required && (converted === undefined || converted === null || (Array.isArray(converted) && converted.length === 0))) {
      return { invalid: field };
    }
    if (original) {
      const before = payloadValueOf(field, original[field.key] ?? '');
      if (JSON.stringify(before) === JSON.stringify(converted)) continue;
      // An emptied optional text goes back to Home Assistant's default.
      if (converted === undefined) continue;
    } else if (converted === undefined) {
      continue;
    }
    payload[field.key] = converted;
  }
  return { payload };
}

function FieldRow({ field, value, onChange }: { field: HaFormField; value: string | boolean | string[]; onChange: (next: string | boolean | string[]) => void }) {
  const { t } = useI18n();
  const id = useId();
  const label = `${t(field.label)}${field.required ? ' *' : ''}`;
  if (field.kind === 'bool') {
    return (
      <div className="flex min-h-11 items-center gap-3">
        <span className="min-w-0 flex-1 text-sm">{t(field.label)}</span>
        <GlassToggle checked={value === true} label={t(field.label)} onChange={onChange} />
      </div>
    );
  }
  let control: ReactNode;
  if (field.kind === 'lines') {
    control = (
      <textarea
        id={id}
        rows={4}
        value={Array.isArray(value) ? value.join('\n') : ''}
        onChange={(event) => onChange(event.target.value.split('\n'))}
        className="ui-input w-full min-w-0 rounded-xl px-3 py-2 text-sm outline-none"
      />
    );
  } else if (field.kind === 'choice') {
    control = (
      <select id={id} className={HA_INPUT_CLASS} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)}>
        {field.nullable || !field.required ? <option value="">{t('haSettings.form.none')}</option> : null}
        {(field.choices ?? []).map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    );
  } else if (field.kind === 'multi') {
    const selected = new Set(Array.isArray(value) ? value : []);
    control = (field.choices ?? []).length === 0 ? (
      <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.form.nothingToChoose')}</p>
    ) : (
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-label`}>
        {(field.choices ?? []).map((choice) => {
          const on = selected.has(choice.value);
          return (
            <button
              key={choice.value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = new Set(selected);
                if (on) next.delete(choice.value);
                else next.add(choice.value);
                onChange([...next]);
              }}
              className={`ui-control min-h-9 rounded-full px-3 text-xs font-semibold ${on ? 'ui-switch-accent-on' : ''}`}
            >
              {choice.label}
            </button>
          );
        })}
      </div>
    );
  } else {
    const numeric = field.kind === 'number' || field.kind === 'int' || field.kind === 'intOrNull';
    control = (
      <input
        id={id}
        className={HA_INPUT_CLASS}
        inputMode={numeric ? 'decimal' : undefined}
        placeholder={field.kind === 'duration' ? '00:30:00' : field.kind === 'icon' ? 'mdi:lightbulb' : undefined}
        maxLength={255}
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      <label id={`${id}-label`} htmlFor={id} className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">
        {label}
      </label>
      {control}
      {field.hint ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t(field.hint)}</p> : null}
    </div>
  );
}

export function HaItemForm({
  fields,
  initial,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
  onInvalid,
}: {
  fields: readonly HaFormField[];
  initial: HaFormValues;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: HaFormValues) => void;
  onCancel?: () => void;
  onInvalid?: (field: HaFormField) => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<HaFormValues>(initial);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const missing = fields.find((field) => field.required && payloadValueOf(field, values[field.key] ?? '') === undefined);
        if (missing && onInvalid) onInvalid(missing);
        else onSubmit(values);
      }}
    >
      {fields.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={values[field.key] ?? ''}
          onChange={(next) => setValues((current) => ({ ...current, [field.key]: next }))}
        />
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="submit"
          disabled={busy}
          className="ui-control inline-flex min-h-9 items-center rounded-full px-4 text-xs font-semibold disabled:opacity-50"
        >
          {submitLabel}
        </button>
        {onCancel ? <HaSmallButton onClick={onCancel}>{t('haSettings.form.cancel')}</HaSmallButton> : null}
      </div>
    </form>
  );
}
