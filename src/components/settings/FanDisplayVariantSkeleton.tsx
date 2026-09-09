import React from 'react';
import type { WidgetDisplayVariant } from '../widgets/widgetDisplayVariant';

type FanDisplayVariantSkeletonProps = {
  variant: WidgetDisplayVariant;
  active: boolean;
  disabled: boolean;
  /** Number of speed detents to draw. Omitted when the fan has no SET_SPEED. */
  speedCount?: number;
  /** Whether to draw the preset row, so the preview matches what the fan declares. */
  showPresets?: boolean;
};

export function FanDisplayVariantSkeleton({
  variant,
  active,
  disabled,
  speedCount = 6,
  showPresets = true,
}: FanDisplayVariantSkeletonProps) {
  const accent = active
    ? 'bg-[color:rgb(var(--ui-accent-rgb)/0.72)]'
    : disabled ? 'bg-[color:var(--ui-fill-tertiary)]' : 'bg-sky-400/70';
  const soft = active
    ? 'bg-[color:rgb(var(--ui-accent-secondary-rgb)/0.28)]'
    : disabled ? 'bg-[color:var(--ui-fill-tertiary)]' : 'bg-[color:var(--ui-fill-secondary)]';
  const muted = disabled ? 'bg-[color:var(--ui-fill-tertiary)]' : 'bg-[color:var(--ui-fill-primary)]';
  const frame = 'dashboard-content-surface-soft overflow-hidden rounded-[0.82rem] p-2';

  const header = () => (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${soft}`}>
        <span className={`h-2 w-2 rounded-full ${accent}`} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`h-1.5 w-[68%] rounded-full ${muted}`} />
        <span className={`h-1 w-[44%] rounded-full ${soft}`} />
      </span>
      <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${soft}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${accent}`} />
      </span>
    </span>
  );

  const speedRail = (
    <span className="flex min-w-0 items-center gap-1">
      <span className={`h-1.5 w-4 shrink-0 rounded-full ${muted}`} />
      <span className="flex min-w-0 flex-1 items-center gap-0.5">
        {Array.from({ length: Math.max(2, Math.min(8, speedCount)) }, (_, index) => (
          <span key={index} className={`h-1.5 min-w-0 flex-1 rounded-full ${index === 0 ? accent : soft}`} />
        ))}
      </span>
    </span>
  );

  const presetRail = (
    <span className="flex min-w-0 items-center gap-1">
      {Array.from({ length: 3 }, (_, index) => (
        <span
          key={index}
          className={`h-2.5 min-w-0 flex-1 rounded-full ${index === 0 ? accent : 'bg-[color:var(--ui-fill-tertiary)]'}`}
        />
      ))}
    </span>
  );

  if (variant === 'mini') {
    return <div className="flex h-[4.75rem] items-center"><div className={`${frame} h-12 w-full`}>{header()}</div></div>;
  }
  if (variant === 'compact') {
    return <div className="flex h-[4.75rem] items-center"><div className={`${frame} h-[3.45rem] w-full`}>{header()}</div></div>;
  }
  if (variant === 'standard') {
    return (
      <div className="flex h-[4.75rem] items-center">
        <div className={`${frame} flex h-[4.2rem] w-full flex-col justify-between gap-1.5`}>
          {header()}
          {speedRail}
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-[4.75rem] items-center">
      <div className={`${frame} flex h-[4.55rem] w-full flex-col justify-between gap-1`}>
        {header()}
        {speedRail}
        {showPresets ? presetRail : null}
      </div>
    </div>
  );
}
