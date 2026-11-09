// The bar colour of each metric tone, shared by the System page's meters.

import type { MetricTone } from '../systemReadingsModel';

// Theme tokens, so a bar keeps its contrast on the light theme as well.
export const TONE: Record<MetricTone, { barColor: string }> = {
  ok: { barColor: 'var(--ui-success, rgb(34,197,94))' },
  warn: { barColor: 'var(--ui-warning, rgb(251,146,60))' },
  danger: { barColor: 'var(--ui-danger, rgb(239,68,68))' },
};
