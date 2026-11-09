// One card of the System page's bento grid: an icon and a title, optionally
// a link and something on the right of the header, then the card's content.

import type React from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

export function BentoCard({
  icon: Icon,
  title,
  subtitle,
  className = '',
  headerRight,
  onTitleClick,
  danger = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  className?: string;
  headerRight?: React.ReactNode;
  onTitleClick?: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  const TitleTag = onTitleClick ? 'button' : 'div';
  return (
    <section
      className={`dashboard-content-surface flex h-full min-w-0 flex-col overflow-hidden rounded-xl p-5 sm:p-6 ${
        danger ? 'border-[color:color-mix(in_srgb,var(--ui-danger)_28%,transparent)]' : ''
      } ${className}`}
    >
      <header className="relative flex items-start justify-between gap-3">
        <TitleTag
          type={onTitleClick ? 'button' : undefined}
          onClick={onTitleClick}
          className={`group flex min-w-0 items-center gap-3 text-left ${onTitleClick ? 'cursor-pointer' : ''}`}
        >
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              danger
                ? 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'
                : 'bg-[color:rgb(var(--ui-accent-rgb)/0.12)] text-[color:rgb(var(--ui-accent-rgb)/0.90)]'
            }`}
          >
            <Icon size={17} />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span
                className={`truncate text-[0.95rem] font-semibold tracking-[-0.01em] ${
                  danger ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-text-primary)]'
                }`}
              >
                {title}
              </span>
              {onTitleClick ? (
                <ChevronRight
                  size={14}
                  className="shrink-0 text-[color:var(--ui-text-secondary)] transition-transform group-hover:translate-x-0.5"
                />
              ) : null}
            </span>
            {subtitle ? (
              <span className="mt-0.5 block truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">{subtitle}</span>
            ) : null}
          </span>
        </TitleTag>
        {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
      </header>
      <div className="relative mt-4 flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}
