// The row of a SettingsList that picks one option, such as a theme or a
// language.

import type React from 'react';
import { Check } from 'lucide-react';

// A row of a single choice (theme, language): the chosen one carries a check.
export function SettingsChoiceRow({
  leading,
  title,
  selected,
  onSelect,
}: {
  leading: React.ReactNode;
  title: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
      >
        {leading}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{title}</span>
        {selected ? (
          <Check size={18} strokeWidth={2.5} aria-hidden="true" className="shrink-0 text-[color:var(--ui-accent)]" />
        ) : (
          <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
        )}
      </button>
    </li>
  );
}
