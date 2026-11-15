import { useSyncExternalStore } from 'react';

/**
 * Whether this device shows its screensaver, and the way to ask for it from
 * outside the wall tablet layer: a device tells Home Assistant what its screen
 * shows, and another device can put it to sleep or wake it (deviceProtocol.ts).
 */

export type ScreensaverRequest = 'sleep' | 'wake';

let shown = false;
const shownListeners = new Set<() => void>();
const requestListeners = new Set<(request: ScreensaverRequest) => void>();

export function isScreensaverShown() {
  return shown;
}

/** Said by the wall tablet layer as the screensaver comes and goes. */
export function setScreensaverShown(next: boolean) {
  if (shown === next) return;
  shown = next;
  shownListeners.forEach((listener) => listener());
}

export function subscribeScreensaverShown(listener: () => void) {
  shownListeners.add(listener);
  return () => {
    shownListeners.delete(listener);
  };
}

/** Whether the screensaver covers the page now (Home's weather then rests). */
export function useScreensaverShown() {
  return useSyncExternalStore(subscribeScreensaverShown, isScreensaverShown, () => false);
}

export function requestScreensaver(request: ScreensaverRequest) {
  requestListeners.forEach((listener) => listener(request));
}

export function subscribeScreensaverRequests(listener: (request: ScreensaverRequest) => void) {
  requestListeners.add(listener);
  return () => {
    requestListeners.delete(listener);
  };
}
