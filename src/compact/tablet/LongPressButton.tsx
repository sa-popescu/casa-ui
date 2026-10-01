import { useEffect, useRef, useState, type ReactNode } from 'react';
import { announcePolite } from '../../components/compact';
import './tablet.css';

/** How long a finger has to stay on the button. */
export const LONG_PRESS_MS = 800;

/**
 * A button that acts only after a long press, for what a passer-by must not
 * start by brushing the wall tablet (edit mode). A short tap says how to use
 * it instead. From the keyboard, Enter or Space act at once: nobody presses a
 * key by accident.
 */
export function LongPressButton({
  onConfirm,
  hint,
  className = 'cx-header-button',
  children,
}: {
  onConfirm: () => void;
  /** Shown and announced after a short tap. */
  hint: string;
  className?: string;
  children: ReactNode;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef(false);
  const [isHolding, setIsHolding] = useState(false);
  const [showHint, setShowHint] = useState(false);

  const cancelTimer = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => () => cancelTimer(), []);

  // The hint goes away on its own.
  useEffect(() => {
    if (!showHint) return;
    const timer = setTimeout(() => setShowHint(false), 3_000);
    return () => clearTimeout(timer);
  }, [showHint]);

  const release = (completed: boolean) => {
    const wasHolding = timerRef.current !== null;
    cancelTimer();
    setIsHolding(false);
    if (wasHolding && !completed && !firedRef.current) {
      setShowHint(true);
      announcePolite(hint);
    }
  };

  return (
    <span className="cx-long-press">
      <button
        type="button"
        className={`${className} cx-long-press__button`}
        data-holding={isHolding || undefined}
        onPointerDown={(event) => {
          // Only the main button, a finger or a pen.
          if (event.button > 0) return;
          firedRef.current = false;
          setShowHint(false);
          setIsHolding(true);
          cancelTimer();
          timerRef.current = setTimeout(() => {
            timerRef.current = null;
            firedRef.current = true;
            setIsHolding(false);
            onConfirm();
          }, LONG_PRESS_MS);
        }}
        onPointerUp={() => release(false)}
        onPointerLeave={() => {
          if (timerRef.current !== null) release(false);
        }}
        onPointerCancel={() => release(false)}
        // A long touch opens the context menu on Android and selects text on iPadOS.
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => {
          // detail 0: Enter or Space. A pointer click is handled by the hold.
          if (event.detail === 0) onConfirm();
        }}
      >
        {children}
      </button>
      {showHint ? (
        // Read out by announcePolite; this copy is for the eyes.
        <span className="cx-long-press__hint" aria-hidden="true">
          {hint}
        </span>
      ) : null}
    </span>
  );
}
