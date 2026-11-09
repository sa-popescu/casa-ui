// A small status pill with a dot, for the header of a System page card.

import type React from 'react';
import { STATUS_DOT, type StatusTone } from '../../statusTone';

const STATUS_CHIP: Record<StatusTone, string> = {
  ok: 'border-[color:color-mix(in_srgb,var(--ui-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_10%,transparent)] text-[color:var(--ui-success)]',
  warn: 'border-[color:color-mix(in_srgb,var(--ui-warning)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_10%,transparent)] text-[color:var(--ui-warning)]',
  danger: 'border-[color:color-mix(in_srgb,var(--ui-danger)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_10%,transparent)] text-[color:var(--ui-danger)]',
  neutral: 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass-strong)] text-[color:var(--ui-text-secondary)]',
};

export function StatusChip({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_CHIP[tone]}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[tone]}`} />
      {children}
    </span>
  );
}
