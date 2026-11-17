import { useSyncExternalStore } from 'react';
import type { HomeAttentionItem } from './homeAttentionEngine';

/**
 * The "consumable due" notices of the Activity inbox (a filter, the water).
 * A watcher that loads apart from the shell works them out
 * (compact/equipment/consumables/ConsumableWatcher.tsx), since knowing an
 * appliance's consumables takes the whole profile engine; this small store
 * is where it leaves them and where the inbox reads them.
 */

const NONE: readonly HomeAttentionItem[] = [];
let notices: readonly HomeAttentionItem[] = NONE;
const listeners = new Set<() => void>();

export function setConsumableNotices(next: readonly HomeAttentionItem[]) {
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

export function useConsumableNotices(): readonly HomeAttentionItem[] {
  return useSyncExternalStore(subscribe, read, read);
}
