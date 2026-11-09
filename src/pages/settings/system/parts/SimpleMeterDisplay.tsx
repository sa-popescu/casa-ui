// A large reading with a thin bar under it, as the Vitality card shows the
// processor load and temperature.

import { clamp } from '../../../../utils/values';
import type { MetricTone } from '../systemReadingsModel';
import { TONE } from './meterColors';

export function SimpleMeterDisplay({
  value,
  percent,
  label,
  tone,
}: {
  value: string;
  percent: number | null;
  label: string;
  tone: MetricTone;
}) {
  const barWidth = percent === null ? 0 : clamp(percent, 0, 100);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="text-center">
        <span className="text-4xl font-semibold tracking-[-0.02em] text-[color:var(--ui-text-primary)]">{value}</span>
        <p className="mt-1 text-xs font-medium text-[color:var(--ui-text-secondary)]">{label}</p>
      </div>
      <div className="w-full max-w-xs">
        <div className="h-1.5 w-full rounded-full bg-[color:var(--ui-surface-glass)]">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${barWidth}%`,
              backgroundColor: TONE[tone].barColor,
            }}
          />
        </div>
      </div>
    </div>
  );
}
