import { useSyncExternalStore } from 'react';

/**
 * The black screen: a black layer over everything, since a page cannot reach
 * the backlight. It is asked for by this device itself (the button in a
 * camera's bar) or from another device (DeviceAgent), and a tap or a key ends
 * it (BlackScreenLayer). Kept here, outside both, because the baby monitor can
 * load on its own, without the board that runs the device agent.
 */

let shown = false;
// While another device has locked this one's touches, a key does not end it.
let touchLocked = false;
const listeners = new Set<() => void>();

export function isBlackScreenShown() {
  return shown;
}

export function setBlackScreen(next: boolean) {
  if (shown === next) return;
  shown = next;
  listeners.forEach((listener) => listener());
}

export function subscribeBlackScreen(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBlackScreen() {
  return useSyncExternalStore(subscribeBlackScreen, isBlackScreenShown, () => false);
}

/** Said by the device agent as it locks and frees this device's touches. */
export function setBlackScreenTouchLocked(locked: boolean) {
  touchLocked = locked;
}

export function isBlackScreenTouchLocked() {
  return touchLocked;
}
