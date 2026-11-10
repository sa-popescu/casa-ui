// The four tones a status takes on the Settings pages, the dot that draws
// one next to a value, and how a sensor's health maps onto them.

import type { BinaryHealth } from './systemSensors/binaryHealth';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'neutral';

// Theme tokens only: the light theme darkens them for contrast on white.
export const STATUS_DOT: Record<StatusTone, string> = {
  ok: 'bg-[color:var(--ui-success)]',
  warn: 'bg-[color:var(--ui-warning)]',
  danger: 'bg-[color:var(--ui-danger)]',
  neutral: 'bg-[color:var(--ui-text-tertiary)]',
};

export function healthTone(health: BinaryHealth, problemTone: StatusTone = 'danger'): StatusTone {
  return health === 'ok' ? 'ok' : health === 'problem' ? problemTone : 'neutral';
}
