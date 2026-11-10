// One weather figure in the phone overview of the irrigation app.

import type { LucideIcon } from 'lucide-react';

export function SheetMetric({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] px-2 py-3 text-center text-[color:var(--ui-text-primary)]">
      <Icon className="mx-auto h-4 w-4 text-[color:var(--ui-tone-power-text)]" strokeWidth={1.8} aria-hidden="true" />
      <p className="mt-1 truncate text-[9px] text-[color:var(--ui-text-secondary)]">{label}</p>
      <p className="mt-0.5 truncate text-xs font-semibold">{value}</p>
    </div>
  );
}
