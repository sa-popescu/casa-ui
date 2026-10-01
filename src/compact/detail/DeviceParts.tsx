import { Minus, Plus, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { RangeField } from './DetailParts';
import type { DetailSetting } from './relatedEntities';
import './devices.css';

// Parts for the device details added with the scenes, helpers and appliances.
// They build on DetailParts and share its look.

// One quiet line under a control: "Now 23,5° · Cooling", "Last run 5 min ago".
export function StatusLine({ children, tone }: { children: string; tone?: 'error' | 'success' }) {
  return (
    <p className="cx-dev-status" data-tone={tone}>
      {children}
    </p>
  );
}

// The main action of a device that does one thing: Run, Activate, Press.
export function ActionButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  busy = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button type="button" className="cx-power-button" onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>
      <Icon size={18} aria-hidden="true" />
      {label}
    </button>
  );
}

// A big reading: "23,5" with "°C" beside it.
export function BigValue({ value, unit, caption }: { value: string; unit?: string; caption?: string }) {
  return (
    <div className="cx-dev-value">
      <span className="cx-dev-value__number">
        {value}
        {unit ? <span className="cx-dev-value__unit">{unit === '%' ? unit : ` ${unit}`}</span> : null}
      </span>
      {caption ? <span className="cx-dev-value__caption">{caption}</span> : null}
    </div>
  );
}

export type StepperSide = {
  caption: string;
  value: number;
  decreaseLabel: string;
  increaseLabel: string;
  canDecrease: boolean;
  canIncrease: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
};

// Two set points side by side, e.g. "Heat to 20°" and "Cool to 24°".
export function RangeStepper({ sides, format }: { sides: [StepperSide, StepperSide]; format: (value: number) => string }) {
  return (
    <div className="cx-dev-range-stepper">
      {sides.map((side) => (
        <div key={side.caption} className="cx-dev-range-stepper__side">
          <span className="cx-dev-range-stepper__caption">{side.caption}</span>
          <div className="cx-dev-range-stepper__row">
            <button
              type="button"
              className="cx-dev-small-round"
              onClick={side.onDecrease}
              disabled={!side.canDecrease}
              aria-label={side.decreaseLabel}
            >
              <Minus size={18} aria-hidden="true" />
            </button>
            <span className="cx-dev-range-stepper__value" aria-live="polite">{format(side.value)}</span>
            <button
              type="button"
              className="cx-dev-small-round"
              onClick={side.onIncrease}
              disabled={!side.canIncrease}
              aria-label={side.increaseLabel}
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// A native select, so phones show their own picker for a long list.
export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const known = options.some((option) => option.value === value);
  return (
    <select className="cx-dev-select" value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}>
      {known ? null : <option value={value}>{value}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export type SettingCommands = {
  onSelect: (entityId: string, option: string) => void;
  onValue: (entityId: string, value: number) => void;
  onPress: (entityId: string) => void;
};

// The device's other settings: modes as a picker, buttons to press, and levels
// as sliders under the list.
export function SettingList({ items, commands }: { items: DetailSetting[]; commands: SettingCommands }) {
  const { t, formatNumber } = useI18n();
  const rows = items.filter((item) => item.kind !== 'number');
  const numbers = items.filter((item): item is Extract<DetailSetting, { kind: 'number' }> => item.kind === 'number');
  return (
    <>
      {rows.length > 0 ? (
        <ul className="cx-detail-list">
          {rows.map((item) => (
            <li key={item.entityId} className="cx-detail-list__row">
              <span className="cx-detail-list__label">{item.label}</span>
              {item.kind === 'select' ? (
                <SelectField
                  label={item.label}
                  value={item.value}
                  options={item.options}
                  onChange={(option) => commands.onSelect(item.entityId, option)}
                />
              ) : (
                <button type="button" className="cx-dev-row-button" onClick={() => commands.onPress(item.entityId)}>
                  {t('detailDevices.detail.press')}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {numbers.map((item) => (
        <RangeField
          key={item.entityId}
          label={item.label}
          value={item.value}
          min={item.min}
          max={item.max}
          step={item.step}
          format={(value) => {
            const text = formatNumber(value, { maximumFractionDigits: 2 });
            return item.unit ? (item.unit === '%' ? `${text}%` : `${text} ${item.unit}`) : text;
          }}
          onCommit={(value) => commands.onValue(item.entityId, value)}
        />
      ))}
    </>
  );
}
