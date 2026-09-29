import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type Options = {
  onClose: () => void;
  // Keys the dialog handles itself while focus is not in a text field.
  onKey?: (event: KeyboardEvent) => boolean;
};

/**
 * The modal behaviour of the player, the same as the compact DetailSheet's:
 * focus moves into the dialog and stays there, Escape closes it, the page
 * behind does not scroll, and focus returns to whatever opened it.
 */
export function useModalDialog(dialogRef: RefObject<HTMLElement | null>, { onClose, onKey }: Options) {
  const handlersRef = useRef({ onClose, onKey });
  handlersRef.current = { onClose, onKey };

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (dialog && active && active !== document.body && !dialog.contains(active)) return;
      if (event.key === 'Escape') {
        // In full screen the browser leaves full screen first.
        if (document.fullscreenElement) return;
        event.stopPropagation();
        handlersRef.current.onClose();
        return;
      }
      const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
      if (!typing && handlersRef.current.onKey?.(event)) {
        event.preventDefault();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (active === dialog || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [dialogRef]);
}
