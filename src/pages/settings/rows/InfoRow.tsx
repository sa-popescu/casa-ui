// A read-only line inside a card, an icon beside a title and its value, as
// the Advanced page lists the version and the entity count.

import type { LucideIcon } from 'lucide-react';

export function InfoRow({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle: string }) {
  return (
    <div className="flex items-center gap-2.5 border-t border-[color:var(--ui-border)] py-2.5 first:border-t-0">
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-surface-glass)] text-[color:var(--ui-text-secondary)]">
        <Icon size={14} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-[color:var(--ui-text-primary)]">{title}</p>
        <p className="truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">{subtitle}</p>
      </div>
    </div>
  );
}
