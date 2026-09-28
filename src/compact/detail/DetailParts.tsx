import { useEffect, useState, type ReactNode } from 'react';
import { Minus, Plus, Power, type LucideIcon } from 'lucide-react';
import { Switch } from '../../components/compact';
import './detail.css';

// The building blocks the compact device details share. Each one draws a
// single control; the panels decide what to show and which command it runs.

export function DetailSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="cx-detail-section">
      {title ? <h3 className="cx-detail-section__title">{title}</h3> : null}
      {children}
    </section>
  );
}

export function PowerButton({
  isOn,
  onLabel,
  offLabel,
  onClick,
  disabled = false,
}: {
  isOn: boolean;
  onLabel: string;
  offLabel: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="cx-power-button"
      data-on={isOn ? '' : undefined}
      onClick={onClick}
      disabled={disabled}
    >
      <Power size={18} aria-hidden="true" />
      {isOn ? offLabel : onLabel}
    </button>
  );
}

export function BigStepper({
  value,
  caption,
  decreaseLabel,
  increaseLabel,
  onDecrease,
  onIncrease,
  canDecrease = true,
  canIncrease = true,
}: {
  value: string;
  caption: string;
  decreaseLabel: string;
  increaseLabel: string;
  onDecrease: () => void;
  onIncrease: () => void;
  canDecrease?: boolean;
  canIncrease?: boolean;
}) {
  return (
    <div className="cx-detail-stepper">
      <button type="button" className="cx-round-button" onClick={onDecrease} aria-label={decreaseLabel} disabled={!canDecrease}>
        <Minus size={22} aria-hidden="true" />
      </button>
      <div className="cx-detail-stepper__value">
        <span className="cx-detail-stepper__number" aria-live="polite">{value}</span>
        <span className="cx-detail-stepper__caption">{caption}</span>
      </div>
      <button type="button" className="cx-round-button" onClick={onIncrease} aria-label={increaseLabel} disabled={!canIncrease}>
        <Plus size={22} aria-hidden="true" />
      </button>
    </div>
  );
}

export type DetailOption = { value: string; label: string; icon?: LucideIcon };

// Few options with icons (climate modes): a grid of equal buttons.
export function OptionGrid({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: DetailOption[];
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <div className="cx-option-grid" role="group" aria-label={label}>
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            className="cx-option"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {Icon ? <Icon size={18} aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// Any number of text options (fan speeds, presets): chips that scroll sideways.
export function ChoiceRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: DetailOption[];
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <div className="cx-choice-row" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="cx-choice"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// A slider that follows the finger locally and sends one command on release,
// so dragging does not flood Home Assistant.
export function RangeField({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  format,
  onCommit,
  ends,
  disabled = false,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format: (value: number) => string;
  onCommit: (value: number) => void;
  ends?: [string, string];
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isDragging) setDraft(value);
  }, [isDragging, value]);

  const commit = () => {
    setIsDragging(false);
    if (draft !== value) onCommit(draft);
  };

  return (
    <label className="cx-range">
      <span className="cx-range__head">
        {label}
        <span className="cx-range__value">{format(draft)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        disabled={disabled}
        onChange={(event) => {
          setIsDragging(true);
          setDraft(Number(event.target.value));
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={() => {
          if (isDragging) commit();
        }}
      />
      {ends ? (
        <span className="cx-range__ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </span>
      ) : null}
    </label>
  );
}

export type DetailToggle = { entityId: string; label: string; isOn: boolean };
export type DetailReading = { entityId: string; label: string; value: string };

export function ToggleList({ items, onToggle }: { items: DetailToggle[]; onToggle: (entityId: string, next: boolean) => void }) {
  if (items.length === 0) return null;
  return (
    <ul className="cx-detail-list">
      {items.map((item) => (
        <li key={item.entityId} className="cx-detail-list__row">
          <span className="cx-detail-list__label">{item.label}</span>
          <Switch checked={item.isOn} onChange={(next) => onToggle(item.entityId, next)} label={item.label} />
        </li>
      ))}
    </ul>
  );
}

export function ReadingList({ items }: { items: DetailReading[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="cx-detail-list">
      {items.map((item) => (
        <li key={item.entityId} className="cx-detail-list__row">
          <span className="cx-detail-list__label">{item.label}</span>
          <span className="cx-detail-list__value">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

// Home Assistant's raw option names ("fan_only", "quiet") as words.
export function humanizeOption(value: string) {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

export function numberAttribute(attributes: Record<string, unknown> | undefined, key: string): number | undefined {
  const raw = attributes?.[key];
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

export function stringAttribute(attributes: Record<string, unknown> | undefined, key: string): string | undefined {
  const raw = attributes?.[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}
