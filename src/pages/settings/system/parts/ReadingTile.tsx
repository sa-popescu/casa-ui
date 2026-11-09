// One reading on the Network and Hardware cards, and the grid helpers the
// two cards lay their tiles out with.

import type { LucideIcon } from 'lucide-react';
import { STATUS_DOT, type StatusTone } from '../../statusTone';

export type ReadingTileEntry = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: StatusTone;
};

/** Makes the last of an odd number of tiles fill its row instead of leaving a hole. */
export function oddLastSpan(index: number, count: number, span: string) {
  return count > 1 && count % 2 === 1 && index === count - 1 ? span : '';
}

// One reading on the Network and Hardware cards. A tone adds a status dot,
// and a problem tone also colours the value so it reads without the dot.
export function ReadingTile({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  className = '',
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: StatusTone;
  className?: string;
}) {
  const valueColor =
    tone === 'danger'
      ? 'text-[color:var(--ui-danger)]'
      : tone === 'warn'
        ? 'text-[color:var(--ui-warning)]'
        : 'text-[color:var(--ui-text-primary)]';
  return (
    <div className={`min-w-0 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3 ${className}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
        <Icon size={13} className="shrink-0" />
        <span className="truncate">{label}</span>
      </p>
      <p className={`mt-1.5 flex min-w-0 items-center gap-2 text-lg font-semibold tracking-[-0.02em] ${valueColor}`}>
        {tone ? <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[tone]}`} /> : null}
        <span className="truncate">{value}</span>
      </p>
      {hint ? (
        <p className="mt-0.5 truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}
