import { useSyncExternalStore } from 'react';

/**
 * The black screen: a black layer over everything, since a page cannot reach
 * the backlight. It is asked for by this device itself (the button in a
 * camera's bar) or from another device (DeviceAgent), and only a tap on the
 * screen ends it (BlackScreenLayer). Kept here, outside both, because the baby monitor can
 * load on its own, without the board that runs the device agent.
 *
 * It outlives a reload of the page (the baby player's last resort, an update
 * of Casa UI, Home Assistant coming back): it is kept for this tab until
 * something ends it, so a sleeping room does not light up by itself.
 *
 * Asked for from a camera's bar it is a mode: a tap shows the picture for a
 * moment and the screen goes black again by itself (BlackScreenLayer), until
 * the bar's button turns the mode off or the camera view closes. Asked for
 * from another device it ends at the first tap, as before.
 */

const STORAGE_KEY = 'casaui.blackScreen.v1';
const MODE_STORAGE_KEY = 'casaui.blackScreen.mode.v1';

function readFlag(key: string): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function keepFlag(key: string, next: boolean) {
  try {
    if (next) window.sessionStorage.setItem(key, '1');
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage blocked: the black screen still works, it just ends with a reload.
  }
}

let shown = readFlag(STORAGE_KEY);
// The camera's black screen mode (see above).
let mode = readFlag(MODE_STORAGE_KEY);
// While another device has locked this one's touches, a key does not end it.
let touchLocked = false;
const listeners = new Set<() => void>();

export function isBlackScreenShown() {
  return shown;
}

export function setBlackScreen(next: boolean) {
  if (shown === next) return;
  shown = next;
  keepFlag(STORAGE_KEY, next);
  listeners.forEach((listener) => listener());
}

export function isBlackScreenMode() {
  return mode;
}

/** The camera's black screen mode: on goes black now, off brings the picture back. */
export function setBlackScreenMode(next: boolean) {
  if (mode !== next) {
    mode = next;
    keepFlag(MODE_STORAGE_KEY, next);
    listeners.forEach((listener) => listener());
  }
  setBlackScreen(next);
}

/** Ends the black screen and its mode: a page or a wake asked for from another device. */
export function endBlackScreen() {
  setBlackScreenMode(false);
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

export function useBlackScreenMode() {
  return useSyncExternalStore(subscribeBlackScreen, isBlackScreenMode, () => false);
}

/** Said by the device agent as it locks and frees this device's touches. */
export function setBlackScreenTouchLocked(locked: boolean) {
  touchLocked = locked;
}

export function isBlackScreenTouchLocked() {
  return touchLocked;
}
