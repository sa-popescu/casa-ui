// A compact labelled meter, as the Vitality card lists memory, disk and swap.

import type { LucideIcon } from 'lucide-react';
import { clamp } from '../../../../utils/values';
import type { MetricTone } from '../systemReadingsModel';
import { TONE } from './meterColors';

export function VitalMeter({
  icon: Icon,
  label,
  value,
  hint,
  percent,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  percent: number | null;
  tone: MetricTone;
}) {
  const width = percent === null ? 0 : clamp(percent, 0, 100);
  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
          <Icon size={13} className="text-[color:var(--ui-text-secondary)]" />
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-[color:var(--ui-text-primary)]">{value}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--ui-separator)]">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${width}%`,
            backgroundColor: TONE[tone].barColor,
          }}
        />
      </div>
      {hint ? <p className="mt-1.5 truncate text-[10px] font-medium text-[color:var(--ui-text-secondary)]">{hint}</p> : null}
    </div>
  );
}
