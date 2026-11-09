/**
 * The frame of a Consumption section: its surface, icon, title and subtitle,
 * faded in unless the viewer asked for reduced motion.
 */
import React from 'react';
import { m, useReducedMotion } from 'framer-motion';

export function SectionShell({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const prefersReducedMotion = useReducedMotion();
  return (
    <m.section
      initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="dashboard-content-surface relative overflow-hidden rounded-xl p-4 sm:p-6"
    >
      <div className="relative">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[color:var(--ui-text-primary)] sm:text-xl">
              {title}
            </h2>
            <p className="mt-1.5 max-w-[46rem] text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {subtitle}
            </p>
          </div>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </m.section>
  );
}
