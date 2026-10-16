import { useSyncExternalStore } from 'react';

/**
 * Whether the player sheet is open (CameraPlayerSheet): the radio and the
 * music over a camera's picture, opened from the camera's bar. The bar lives
 * on the camera view, which can be drawn without the board, and the sheet in
 * the board, where the radio and the devices are; this is how they meet.
 */

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

export function openPlayerSheet() {
  set(true);
}

export function closePlayerSheet() {
  set(false);
}

export function isPlayerSheetOpen() {
  return open;
}

export function subscribePlayerSheet(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlayerSheetOpen() {
  return useSyncExternalStore(subscribePlayerSheet, isPlayerSheetOpen, () => false);
}
