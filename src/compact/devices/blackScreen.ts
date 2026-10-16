import { useSyncExternalStore } from 'react';

/**
 * The black screen: a black layer over everything, since a page cannot reach
 * the backlight. It is asked for by this device itself (the button in a
 * camera's bar) or from another device (DeviceAgent), and a tap or a key ends
 * it (BlackScreenLayer). Kept here, outside both, because the baby monitor can
 * load on its own, without the board that runs the device agent.
 *
 * It outlives a reload of the page (the baby player's last resort, an update
 * of Casa UI, Home Assistant coming back): it is kept for this tab until
 * something ends it, so a sleeping room does not light up by itself.
 */

const STORAGE_KEY = 'casaui.blackScreen.v1';

function readKept(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function keep(next: boolean) {
  try {
    if (next) window.sessionStorage.setItem(STORAGE_KEY, '1');
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: the black screen still works, it just ends with a reload.
  }
}

let shown = readKept();
// While another device has locked this one's touches, a key does not end it.
let touchLocked = false;
const listeners = new Set<() => void>();

export function isBlackScreenShown() {
  return shown;
}

export function setBlackScreen(next: boolean) {
  if (shown === next) return;
  shown = next;
  keep(next);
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
