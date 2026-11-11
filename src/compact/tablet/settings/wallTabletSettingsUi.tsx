// The building blocks of the wall tablet settings page: a group of settings
// under a heading, one setting's row, and the look of a field.
import { useId, type ReactNode } from 'react';

// One group of settings on a solid surface, under a small heading (the first
// one, right under the page title, needs none).
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className="mb-6">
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

// A setting: its name and what it does on the left, the control on the right,
// or under it when the control needs the width.
export function Row({
  title,
  description,
  control,
  stacked = false,
  labelId,
}: {
  title: string;
  description?: string;
  control: ReactNode;
  stacked?: boolean;
  labelId?: string;
}) {
  return (
    <li className={`flex min-h-14 gap-3 px-4 py-3 ${stacked ? 'flex-col' : 'items-center'}`}>
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block text-sm font-medium text-[color:var(--ui-text-primary)]">
          {title}
        </span>
        {description ? (
          <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{description}</span>
        ) : null}
      </span>
      <span className={stacked ? 'block w-full' : 'flex shrink-0 items-center'}>{control}</span>
    </li>
  );
}

export const FIELD_CLASS = 'ui-input h-11 min-w-0 rounded-xl px-3 text-sm';
