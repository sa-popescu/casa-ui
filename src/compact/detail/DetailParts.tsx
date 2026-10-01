import { useEffect, useRef, useState, type ReactNode } from 'react';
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

// Keyboard and screen-reader changes arrive without a pointer. They are sent
// after this pause, so holding an arrow key sends one command, not twenty.
export const RANGE_KEYBOARD_COMMIT_MS = 400;
// After a release the slider stays where it was left until Home Assistant
// reports a new value, or until this long passes without one (then the
// device's own value shows again, which is the honest answer to a refusal).
export const RANGE_HOLD_AFTER_COMMIT_MS = 10_000;

// A slider that follows the finger locally and sends one command on release,
// so dragging does not flood Home Assistant and does not jump back while the
// device catches up.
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
  settleKey,
  ariaLabel,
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
  // What marks a new reading from Home Assistant; the value itself unless
  // given. A seek bar's value moves with the clock, so it passes the time
  // the position was reported instead.
  settleKey?: string | number;
  // For a page with several sliders of the same kind: whose volume it is.
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [isInteracting, setIsInteracting] = useState(false);
  const [held, setHeldState] = useState<number | null>(null);
  const heldRef = useRef<number | null>(null);
  const setHeld = (next: number | null) => {
    heldRef.current = next;
    setHeldState(next);
  };
  const draftRef = useRef(value);
  const valueRef = useRef(value);
  const pointerDownRef = useRef(false);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  // A new reading from Home Assistant replaces whatever the slider was holding.
  const settledOn = settleKey ?? value;
  useEffect(() => {
    setHeld(null);
  }, [settledOn]);

  const commit = () => {
    if (commitTimerRef.current !== undefined) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = undefined;
    }
    setIsInteracting(false);
    const next = draftRef.current;
    if (next === valueRef.current) {
      setHeld(null);
      return;
    }
    // Already sent and still waiting for Home Assistant: not sent twice.
    if (next === heldRef.current) return;
    setHeld(next);
    if (holdTimerRef.current !== undefined) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => setHeld(null), RANGE_HOLD_AFTER_COMMIT_MS);
    onCommitRef.current(next);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(
    () => () => {
      // A keyboard change still waiting for its pause is sent, not lost, when
      // the sheet closes.
      if (commitTimerRef.current !== undefined) commitRef.current();
      if (holdTimerRef.current !== undefined) clearTimeout(holdTimerRef.current);
    },
    [],
  );

  // The release can land outside the slider; the window still hears it.
  const watchRelease = () => {
    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      if (!pointerDownRef.current) return;
      pointerDownRef.current = false;
      commitRef.current();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  };

  const shown = isInteracting ? draft : held ?? value;

  return (
    <label className="cx-range">
      <span className="cx-range__head">
        {label}
        <span className="cx-range__value">{format(shown)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-valuetext={format(shown)}
        onPointerDown={() => {
          pointerDownRef.current = true;
          draftRef.current = shown;
          setDraft(shown);
          setIsInteracting(true);
          watchRelease();
        }}
        onChange={(event) => {
          const next = Number(event.target.value);
          draftRef.current = next;
          setDraft(next);
          setIsInteracting(true);
          if (pointerDownRef.current) return;
          if (commitTimerRef.current !== undefined) clearTimeout(commitTimerRef.current);
          commitTimerRef.current = setTimeout(() => commitRef.current(), RANGE_KEYBOARD_COMMIT_MS);
        }}
        onBlur={() => {
          if (commitTimerRef.current !== undefined) commit();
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

export { humanizeOption, optionLabel } from './optionLabels';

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
