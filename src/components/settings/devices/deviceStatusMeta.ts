// How each device health status is painted: its colours and its icon.

import { CircleAlert, ShieldCheck, WifiOff, type LucideIcon } from 'lucide-react';
import type { DeviceHealthStatus } from '../deviceHealthModel';

export const STATUS_META: Record<
  DeviceHealthStatus,
  { className: string; dotClassName: string; icon: LucideIcon }
> = {
  operational: {
    className: 'bg-[color:color-mix(in_srgb,var(--ui-success)_12%,transparent)] text-[color:var(--ui-success)]',
    dotClassName: 'bg-[color:var(--ui-success)]',
    icon: ShieldCheck,
  },
  warning: {
    className: 'bg-[color:color-mix(in_srgb,var(--ui-warning)_12%,transparent)] text-[color:var(--ui-warning)]',
    dotClassName: 'bg-[color:var(--ui-warning)]',
    icon: CircleAlert,
  },
  offline: {
    className: 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]',
    dotClassName: 'bg-[color:var(--ui-danger)]',
    icon: WifiOff,
  },
  unknown: {
    className: 'bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]',
    dotClassName: 'bg-[color:var(--ui-text-tertiary)]',
    icon: CircleAlert,
  },
};
