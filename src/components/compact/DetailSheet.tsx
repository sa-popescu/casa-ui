import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';
import type { TileTone } from './Tile';
import './compact.css';

type DetailSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  tone?: TileTone;
  closeLabel: string;
  // `full` takes the whole height on phones, for a sheet that types (search):
  // the field stays at the top, clear of the on-screen keyboard.
  size?: 'default' | 'full';
  children: ReactNode;
};

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// A device's detail, opened on demand: a bottom sheet on phones and a drawer on
// the right from 768 px (the layout is CSS, see compact.css). Nothing of it is
// on screen while closed. Escape and the scrim close it, focus stays inside
// while it is open and returns to whatever opened it.
export function DetailSheet({ open, onClose, title, subtitle, icon: Icon, tone = 'off', closeLabel, size = 'default', children }: DetailSheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus the dialog itself: its title is announced, and no focus ring lands
    // on the close button before the user has done anything.
    const sheet = sheetRef.current;
    sheet?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog opened from inside the sheet (a PIN pad, a confirmation) sits
      // above it and handles its own keys; the sheet only reacts while focus is
      // on it or nowhere in particular.
      const active = document.activeElement;
      if (sheet && active && active !== document.body && !sheet.contains(active)) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !sheet) return;
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const firstElement = focusable[0];
      const lastElement = focusable[focusable.length - 1];
      const onSheetItself = document.activeElement === sheet;
      if (event.shiftKey && (onSheetItself || document.activeElement === firstElement)) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className="cx-sheet-scrim" onClick={onClose} aria-hidden="true" data-testid="detail-sheet-scrim" />
      <section
        ref={sheetRef}
        className="cx-sheet"
        data-size={size === 'full' ? 'full' : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="cx-sheet__grabber" aria-hidden="true" />
        <header className="cx-sheet__header">
          {Icon ? (
            <span className="cx-sheet__icon cx-tone" data-tone={tone}>
              <Icon size={20} strokeWidth={2} aria-hidden="true" />
            </span>
          ) : null}
          <div className="cx-sheet__titles">
            <h2 id={titleId} className="cx-sheet__title">{title}</h2>
            {subtitle ? <span className="cx-sheet__subtitle">{subtitle}</span> : null}
          </div>
          <button type="button" className="cx-icon-button" onClick={onClose} aria-label={closeLabel}>
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </>,
    document.body,
  );
}
