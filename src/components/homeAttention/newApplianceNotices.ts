import { useSyncExternalStore } from 'react';
import type { HomeAttentionItem } from './homeAttentionEngine';

/**
 * The "new appliance" notices of the Activity inbox. They are worked out by
 * a watcher that loads apart from the shell
 * (compact/equipment/appliances/NewApplianceWatcher.tsx), since knowing what
 * an appliance is takes the whole profile engine; this small store is where
 * it leaves them and where the inbox reads them.
 */

const NONE: readonly HomeAttentionItem[] = [];
let notices: readonly HomeAttentionItem[] = NONE;
const listeners = new Set<() => void>();

export function setNewApplianceNotices(next: readonly HomeAttentionItem[]) {
  const value = next.length === 0 ? NONE : next;
  if (value === notices) return;
  notices = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => notices;

export function useNewApplianceNotices(): readonly HomeAttentionItem[] {
  return useSyncExternalStore(subscribe, read, read);
}
