// The fields of the DIGI sign-in form (DigiSettingsPage.tsx): a labelled
// text field, and a short list of choices (the phone the code goes to, the address).

import { useId } from 'react';
import type { DigiChoice } from '../../../services/digiProtocol';

const INPUT_CLASS = 'ui-input h-11 w-full rounded-xl px-3 text-sm outline-none';

export function TextField({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
  inputMode,
  maxLength,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  inputMode?: 'email' | 'numeric' | 'text';
  maxLength?: number;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className="block space-y-1.5" htmlFor={id}>
      <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{label}</span>
      <input
        id={id}
        className={INPUT_CLASS}
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** One of a few choices: the phone the code goes to, the address. */
export function ChoiceList({
  label,
  choices,
  chosen,
  onChoose,
}: {
  label: string;
  choices: DigiChoice[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="space-y-2">
      {choices.map((item) => (
        <label key={item.id} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm">
          <input type="radio" name={name} checked={chosen === item.id} onChange={() => onChoose(item.id)} />
          <span className="min-w-0 flex-1">{item.label || item.id}</span>
        </label>
      ))}
    </div>
  );
}
