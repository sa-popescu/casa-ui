import type { ToastDraft } from './toastQueue';

/**
 * Toasts a feature publishes itself (a house mode's outcome), shown by the one
 * toast viewport through the same queue as the command toasts, so they share
 * its limits, its dedupe and its place on the screen.
 */

type ToastListener = (draft: ToastDraft) => void;

const listeners = new Set<ToastListener>();

/** Shows a toast; false when no viewport is mounted to show it. */
export function publishToast(draft: ToastDraft): boolean {
  listeners.forEach((listener) => listener(draft));
  return listeners.size > 0;
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
