// The control of a number entity on an appliance page.
import { useEffect, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { HaEntityState } from '../../../../types/ha';
import { RangeField } from '../../../detail/DetailParts';
import type { ApplianceEntity } from '../applianceModel';
import { ConfirmBar, ControlRow } from './controlRows';
import { decimalsOf, isSensitive, numberAttr, stringAttr } from './entityValues';
import { useFormatValue } from './readings';
import type { RunService } from './runService';

/**
 * A number entity: a slider for a short range, −/+ around the value for a
 * few steps, a field for a long range (minutes up to 65536). A sensitive one
 * asks before it is changed.
 */
export function NumberControl({
  entity,
  state,
  run,
  label,
  description,
  format: formatOverride,
}: {
  entity: ApplianceEntity;
  state: HaEntityState | undefined;
  run: RunService;
  label?: string;
  description?: string;
  format?: (value: number) => string;
}) {
  const { t } = useI18n();
  const formatValue = useFormatValue();
  const min = numberAttr(state, 'min') ?? 0;
  const max = numberAttr(state, 'max') ?? 100;
  const step = numberAttr(state, 'step') ?? 1;
  const unit = stringAttr(state, 'unit_of_measurement');
  const current = Number(state?.state);
  const known = Number.isFinite(current);
  const format = formatOverride ?? ((value: number) => formatValue(value, unit, step));
  const [pending, setPending] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const title = label ?? entity.label;
  const unavailable = !state || state.state === 'unavailable';
  const sensitive = isSensitive(entity);
  useEffect(() => setDraft(known ? String(current) : ''), [current, known]);

  const send = (value: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(value / step) * step));
    const rounded = Number(clamped.toFixed(decimalsOf(step)));
    if (sensitive) setPending(rounded);
    else void run('number', 'set_value', { entity_id: entity.entityId, value: rounded });
  };

  const steps = (max - min) / step;
  const mode = stringAttr(state, 'mode');
  let control: ReactNode;
  if (steps > 200) {
    control = (
      <form
        className="cx-eq-number"
        onSubmit={(event) => {
          event.preventDefault();
          // An empty field is not a value: Number('') is 0.
          if (draft.trim() === '') return;
          const value = Number(draft.replace(',', '.'));
          if (Number.isFinite(value)) send(value);
        }}
      >
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={unavailable}
          aria-label={title}
          onChange={(event) => setDraft(event.target.value)}
        />
        {unit ? <span className="cx-eq-muted">{unit}</span> : null}
        <button type="submit" className="ui-button" disabled={unavailable || draft.trim() === '' || draft === String(current)}>{t('equipment.save')}</button>
      </form>
    );
  } else if (mode === 'slider' && steps > 4) {
    control = (
      <RangeField
        label={title}
        ariaLabel={title}
        value={known ? current : min}
        min={min}
        max={max}
        step={step}
        format={format}
        disabled={unavailable}
        onCommit={send}
      />
    );
    return (
      <li className="cx-eq-row cx-eq-row--stacked">
        {description ? <span className="cx-eq-muted">{description}</span> : null}
        <span className="cx-eq-row__control">{control}</span>
        {pending !== null ? (
          <ConfirmBar
            text={t('equipment.confirm.number', { name: title, value: format(pending) })}
            confirmLabel={t('equipment.confirm.apply')}
            onConfirm={() => {
              void run('number', 'set_value', { entity_id: entity.entityId, value: pending });
              setPending(null);
            }}
            onCancel={() => setPending(null)}
          />
        ) : null}
      </li>
    );
  } else {
    control = (
      <span className="cx-eq-number">
        <button type="button" aria-label={t('equipment.number.less', { name: title })} disabled={unavailable || !known || current <= min} onClick={() => send(current - step)}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <span className="cx-eq-number__value" aria-live="polite">{known ? format(current) : '—'}</span>
        <button type="button" aria-label={t('equipment.number.more', { name: title })} disabled={unavailable || !known || current >= max} onClick={() => send(current + step)}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </span>
    );
  }

  return (
    <ControlRow title={title} description={description ?? t('equipment.number.range', { min: format(min), max: format(max) })}>
      {pending !== null ? (
        <ConfirmBar
          text={t('equipment.confirm.number', { name: title, value: format(pending) })}
          confirmLabel={t('equipment.confirm.apply')}
          onConfirm={() => {
            void run('number', 'set_value', { entity_id: entity.entityId, value: pending });
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      ) : (
        control
      )}
    </ControlRow>
  );
}
