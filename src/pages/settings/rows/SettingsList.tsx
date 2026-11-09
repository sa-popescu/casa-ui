// The grouped list of the Settings pages, phone settings style: a small
// heading over rows on one solid surface.

import React from 'react';

// One group of rows on a solid surface, under a small heading.
export function SettingsList({
  title,
  children,
  className = '',
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = React.useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className={className}>
      {title ? (
        <h2
          id={headingId}
          className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]"
        >
          {title}
        </h2>
      ) : null}
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {children}
      </ul>
    </section>
  );
}
