import { useRef, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import './compact.css';

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: LucideIcon;
};

type SegmentedControlProps<T extends string> = {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
};

// A single choice among a few, e.g. an AC mode. A radio group underneath, so
// the arrow keys move between options and only the chosen one is a tab stop.
export function SegmentedControl<T extends string>({ label, options, value, onChange }: SegmentedControlProps<T>) {
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const nextOption = options[next];
    if (!nextOption) return;
    onChange(nextOption.value);
    buttonsRef.current[next]?.focus();
  };

  return (
    <div className="cx-segmented" role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const Icon = option.icon;
        const checked = option.value === value;
        const tabStop = checked || (selectedIndex === -1 && index === 0);
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttonsRef.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={tabStop ? 0 : -1}
            className="cx-segmented__option"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {Icon ? <Icon size={18} strokeWidth={2} aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
