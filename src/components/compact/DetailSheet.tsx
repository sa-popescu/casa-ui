import { useEffect, useId, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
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

// The bottom sheet layout (compact.css) and the drag that closes it.
const PHONE_QUERY = '(max-width: 767px)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
// A pull this far (or a quarter of a short sheet), or a flick this fast,
// closes the sheet; anything less springs it back.
const DISMISS_DISTANCE_PX = 120;
const DISMISS_VELOCITY_PX_PER_MS = 0.6;
const SETTLE_MS = 200;

// Where each open sheet sends focus when it closes, nearest first. A sheet
// opened from inside another one (a device found through search) inherits
// the outer sheet's targets, for when its own opener has gone with it.
const returnTargetsBySheet = new WeakMap<HTMLElement, HTMLElement[]>();

function mediaMatches(query: string) {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

type Drag = { pointerId: number; startY: number; lastY: number; lastTime: number; velocity: number; offset: number };

// A device's detail, opened on demand: a bottom sheet on phones and a drawer on
// the right from 768 px (the layout is CSS, see compact.css). Nothing of it is
// on screen while closed. Escape and the scrim close it, and on phones so does
// pulling its grabber or header down. Focus stays inside while it is open and
// returns to whatever opened it.
export function DetailSheet({ open, onClose, title, subtitle, icon: Icon, tone = 'off', closeLabel, size = 'default', children }: DetailSheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus the dialog itself: its title is announced, and no focus ring lands
    // on the close button before the user has done anything.
    const sheet = sheetRef.current;
    const outerSheet = opener?.closest<HTMLElement>('.cx-sheet');
    const returnTargets = [
      ...(opener ? [opener] : []),
      ...(outerSheet ? returnTargetsBySheet.get(outerSheet) ?? [] : []),
    ];
    if (sheet) returnTargetsBySheet.set(sheet, returnTargets);
    sheet?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog opened from inside the sheet (a PIN pad, a confirmation) sits
      // above it and handles its own keys; the sheet only reacts while focus is
      // on it or nowhere in particular.
      const focused = document.activeElement;
      if (sheet && focused && focused !== document.body && !sheet.contains(focused)) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !sheet) return;
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE));
      const firstElement = focusable[0];
      const lastElement = focusable[focusable.length - 1];
      if (!firstElement || !lastElement) {
        event.preventDefault();
        return;
      }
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
      dragRef.current = null;
      returnTargets.find((target) => target.isConnected)?.focus();
    };
  }, [open]);

  // Moves the sheet down by `offset` pixels and fades the scrim with it.
  const showOffset = (offset: number, animate: boolean) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const transition = animate ? `${SETTLE_MS}ms ease-out` : '';
    sheet.style.transition = animate ? `transform ${transition}` : 'none';
    sheet.style.transform = offset > 0 ? `translateY(${offset}px)` : '';
    const scrim = scrimRef.current;
    if (scrim) {
      scrim.style.transition = animate ? `opacity ${transition}` : 'none';
      const height = sheet.offsetHeight;
      scrim.style.opacity = offset > 0 && height > 0 ? String(Math.max(0, 1 - offset / height)) : '';
    }
  };

  const handleDragStart = (event: ReactPointerEvent<HTMLElement>) => {
    if (size === 'full' || dragRef.current || event.button !== 0 || !mediaMatches(PHONE_QUERY)) return;
    // The close button keeps its tap.
    if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea')) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      offset: 0,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const elapsed = event.timeStamp - drag.lastTime;
    if (elapsed > 0) drag.velocity = (event.clientY - drag.lastY) / elapsed;
    drag.lastY = event.clientY;
    drag.lastTime = event.timeStamp;
    // Only down: the sheet already shows all it can.
    drag.offset = Math.max(0, event.clientY - drag.startY);
    showOffset(drag.offset, false);
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const height = sheetRef.current?.offsetHeight ?? 0;
    const distance = height > 0 ? Math.min(DISMISS_DISTANCE_PX, height / 4) : DISMISS_DISTANCE_PX;
    const dismiss = event.type !== 'pointercancel'
      && drag.offset > 0
      && (drag.offset >= distance || drag.velocity >= DISMISS_VELOCITY_PX_PER_MS);
    // With reduced motion the sheet still follows the finger, which is direct
    // manipulation, but it neither springs back nor slides away on its own.
    const animate = !mediaMatches(REDUCED_MOTION_QUERY);
    if (!dismiss) {
      showOffset(0, animate && drag.offset > 0);
      return;
    }
    if (!animate || height === 0) {
      onCloseRef.current();
      return;
    }
    showOffset(height, true);
    // Unless something closed it meanwhile (Escape, the scrim).
    window.setTimeout(() => {
      if (sheetRef.current?.isConnected) onCloseRef.current();
    }, SETTLE_MS);
  };

  const dragHandlers = {
    onPointerDown: handleDragStart,
    onPointerMove: handleDragMove,
    onPointerUp: handleDragEnd,
    onPointerCancel: handleDragEnd,
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div ref={scrimRef} className="cx-sheet-scrim" onClick={onClose} aria-hidden="true" data-testid="detail-sheet-scrim" />
      <section
        ref={sheetRef}
        className="cx-sheet"
        data-size={size === 'full' ? 'full' : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="cx-sheet__grabber" aria-hidden="true" data-testid="detail-sheet-grabber" {...dragHandlers} />
        <header className="cx-sheet__header" {...dragHandlers}>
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
