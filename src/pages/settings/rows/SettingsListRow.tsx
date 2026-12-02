// The row of a SettingsList that opens something: the hub's rows and the
// links at the top of some pages.

import type React from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { STATUS_DOT, type StatusTone } from '../statusTone';

// A row that opens something: icon (or avatar), title, a one-line value or
// status on the right and a chevron. The value is part of the accessible name,
// so a screen reader hears "Connection, Connected".
export function SettingsListRow({
  icon: Icon,
  leading,
  title,
  subtitle,
  value,
  tone,
  compactValue = false,
  onClick,
}: {
  icon?: LucideIcon;
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  value?: string | null;
  tone?: StatusTone;
  /** On a phone only the status dot shows, the words stay for screen readers: the title keeps its room. */
  compactValue?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] active:bg-[color:var(--ui-fill-secondary)]"
      >
        {leading ?? (Icon ? (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Icon size={17} aria-hidden="true" />
          </span>
        ) : null)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{title}</span>
          {subtitle ? (
            <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">{subtitle}</span>
          ) : null}
        </span>
        {value ? (
          <span className="flex min-w-0 max-w-[48%] shrink-0 items-center gap-1.5 text-sm text-[color:var(--ui-text-secondary)]">
            {tone ? <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[tone]}`} /> : null}
            <span className={compactValue ? 'truncate max-sm:sr-only' : 'truncate'}>{value}</span>
          </span>
        ) : null}
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
      </button>
    </li>
  );
}
