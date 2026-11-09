/**
 * One part of the list of players, under its own small heading.
 */
import React from 'react';

export function Rows({ title, children }: { title: string; children: React.ReactNode }) {
  const headingId = React.useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">
        {title}
      </h3>
      <ul className="flex flex-col gap-2" aria-labelledby={headingId}>
        {children}
      </ul>
    </div>
  );
}
