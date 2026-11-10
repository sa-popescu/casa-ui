// The heading of an Irrigation section: a small label, the title, a sentence,
// and an optional action on the right.

import type { ReactNode } from 'react';

type IrrigationRouteHeaderProps = {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
};

export function IrrigationRouteHeader({ eyebrow, title, description, action }: IrrigationRouteHeaderProps) {
  return (
    <header className="xl:col-span-12">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[color:var(--ui-text-tertiary)]">{eyebrow}</p>
          <h1 className="dashboard-page-title mt-1">{title}</h1>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-[color:var(--ui-text-secondary)] sm:text-sm">{description}</p>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}
