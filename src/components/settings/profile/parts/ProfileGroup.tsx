// A titled group of Profile rows on one surface, the rows split by hairlines.

import type { ReactNode } from 'react';

export function ProfileGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ui-text-secondary)]">
        {title}
      </h2>
      <div className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {children}
      </div>
    </section>
  );
}
