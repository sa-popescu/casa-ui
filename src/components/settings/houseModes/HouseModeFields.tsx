import { useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';
import { GlassCombobox } from '../../ui/GlassCombobox';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../hooks/useHaLiveConnection';

/**
 * The small controls of the modes editor: a number with its limits, room
 * chips, and an entity picker by domain (the compact combobox plus the chosen
 * entities as removable chips).
 */

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const { formatNumber } = useI18n();
  // Typed text is kept while it is being edited ("-" on its way to "-30").
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const decimals = step < 1 ? 1 : 0;
  const commit = (raw: string) => {
    const parsed = Number(raw.replace(',', '.'));
    if (raw.trim() === '' || !Number.isFinite(parsed)) return;
    const rounded = decimals ? Math.round(parsed * 10) / 10 : Math.round(parsed);
    if (rounded >= min && rounded <= max) onChange(rounded);
  };
  return (
    <div className="hm-number">
      <label htmlFor={id} className="hm-label">{label}</label>
      <span className="hm-number__field">
        <input
          id={id}
          type="number"
          inputMode={decimals ? 'decimal' : 'numeric'}
          className="ui-control hm-input hm-input--number"
          value={text}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-describedby={`${id}-range`}
          onChange={(event) => {
            setText(event.target.value);
            commit(event.target.value);
          }}
          onBlur={() => setText(String(value))}
        />
        {suffix ? <span className="hm-number__suffix" aria-hidden="true">{suffix}</span> : null}
      </span>
      <span id={`${id}-range`} className="hm-visually-hidden">
        {`${formatNumber(min)} – ${formatNumber(max)}`}
      </span>
    </div>
  );
}

/** Toggle chips, several may be on: rooms, or the modes a trigger may start from. */
export function ChipChoice({
  label,
  options,
  selected,
  onToggle,
  emptyHint,
}: {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  selected: readonly string[];
  onToggle: (value: string) => void;
  emptyHint?: string;
}) {
  const labelId = useId();
  return (
    <div className="hm-field">
      <span id={labelId} className="hm-label">{label}</span>
      {options.length === 0 ? (
        <p className="hm-hint">{emptyHint}</p>
      ) : (
        <div className="hm-chips" role="group" aria-labelledby={labelId}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="hm-chip"
              aria-pressed={selected.includes(option.value)}
              onClick={() => onToggle(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RoomChips({
  areas,
  selected,
  onToggle,
}: {
  areas: readonly HaArea[];
  selected: readonly string[];
  onToggle: (areaId: string) => void;
}) {
  const { t } = useI18n();
  const options = [...areas]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((area) => ({ value: area.area_id, label: area.name }));
  // A room chosen before it was deleted stays visible, so it can be removed.
  for (const areaId of selected) {
    if (!options.some((option) => option.value === areaId)) options.push({ value: areaId, label: areaId });
  }
  return (
    <ChipChoice
      label={t('houseModes.field.rooms')}
      options={options}
      selected={selected}
      onToggle={onToggle}
      emptyHint={t('houseModes.field.noRooms')}
    />
  );
}

export type EntityOption = { entityId: string; name: string };

export function EntityPicker({
  label,
  options,
  selected,
  onAdd,
  onRemove,
  single = false,
}: {
  label: string;
  options: readonly EntityOption[];
  selected: readonly string[];
  onAdd: (entityId: string) => void;
  onRemove: (entityId: string) => void;
  // One entity only (a scene or a script): choosing replaces it.
  single?: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const names = new Map(options.map((option) => [option.entityId, option.name]));
  const available = options.filter((option) => !selected.includes(option.entityId)).map((option) => option.entityId);
  return (
    <div className="hm-field">
      <GlassCombobox
        variant="compact"
        label={label}
        value={query}
        options={available}
        placeholder={t('houseModes.field.searchPlaceholder')}
        emptyLabel={t('houseModes.field.noEntities')}
        getOptionLabel={(entityId) => names.get(entityId) ?? entityId}
        getOptionDescription={(entityId) => entityId}
        onChange={(value) => {
          if (names.has(value) && !selected.includes(value)) {
            onAdd(value);
            setQuery('');
            return;
          }
          setQuery(value);
        }}
      />
      {selected.length > 0 ? (
        <ul className="hm-chips" aria-label={label}>
          {selected.map((entityId) => (
            <li key={entityId} className="hm-chip hm-chip--static">
              <span className="hm-chip__text">{names.get(entityId) ?? entityId}</span>
              {single ? null : (
                <button
                  type="button"
                  className="hm-chip__remove touch-target-44"
                  aria-label={t('houseModes.field.remove', { name: names.get(entityId) ?? entityId })}
                  onClick={() => onRemove(entityId)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
