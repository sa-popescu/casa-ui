import React, { useId, useRef } from 'react';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Square,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';

export type CameraPtzDirection =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'up_left'
  | 'up_right'
  | 'down_left'
  | 'down_right';

type CameraPtzJoystickProps = {
  activeDirection: CameraPtzDirection | null;
  onDirectionStart: (direction: CameraPtzDirection) => void;
  onDirectionStop: () => void;
  compact?: boolean;
};

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

// The direction the arrow keys held together point to: Up and Left make up_left,
// opposite keys cancel out.
export function resolveArrowDirection(keys: ReadonlySet<string>): CameraPtzDirection | null {
  const up = keys.has('ArrowUp');
  const down = keys.has('ArrowDown');
  const left = keys.has('ArrowLeft');
  const right = keys.has('ArrowRight');
  const vertical = up && !down ? 'up' : down && !up ? 'down' : null;
  const horizontal = left && !right ? 'left' : right && !left ? 'right' : null;
  if (vertical && horizontal) return `${vertical}_${horizontal}`;
  return vertical ?? horizontal;
}

// Hold to move, with a pointer or with the keyboard: while focus is on the pad,
// the arrow keys move the camera for as long as they are held (two together
// move diagonally), Enter or Space holds the focused direction, Escape stops.
export function CameraPtzJoystick({
  activeDirection,
  onDirectionStart,
  onDirectionStop,
  compact = false,
}: CameraPtzJoystickProps) {
  const { t } = useI18n();
  const hintId = useId();
  const heldArrowsRef = useRef(new Set<string>());
  const keyboardDirectionRef = useRef<CameraPtzDirection | null>(null);

  const moveFromKeyboard = (direction: CameraPtzDirection | null) => {
    if (direction === keyboardDirectionRef.current) return;
    keyboardDirectionRef.current = direction;
    if (direction) onDirectionStart(direction);
    else onDirectionStop();
  };

  const stopKeyboard = () => {
    heldArrowsRef.current.clear();
    if (keyboardDirectionRef.current) moveFromKeyboard(null);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (ARROW_KEYS.has(event.key)) {
      event.preventDefault();
      if (event.repeat) return;
      heldArrowsRef.current.add(event.key);
      moveFromKeyboard(resolveArrowDirection(heldArrowsRef.current));
      return;
    }
    if (event.key === 'Escape' && (keyboardDirectionRef.current || activeDirection)) {
      // The first Escape stops the camera; only the next one closes the viewer.
      event.preventDefault();
      event.stopPropagation();
      heldArrowsRef.current.clear();
      keyboardDirectionRef.current = null;
      onDirectionStop();
    }
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!ARROW_KEYS.has(event.key)) return;
    event.preventDefault();
    heldArrowsRef.current.delete(event.key);
    moveFromKeyboard(resolveArrowDirection(heldArrowsRef.current));
  };

  const isHoldKey = (key: string) => key === 'Enter' || key === ' ';

  const bindDirection = (direction: CameraPtzDirection) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onDirectionStart(direction);
    },
    onPointerUp: onDirectionStop,
    onPointerLeave: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.buttons === 0) onDirectionStop();
    },
    onPointerCancel: onDirectionStop,
    onLostPointerCapture: onDirectionStop,
    onContextMenu: (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault(),
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!isHoldKey(event.key)) return;
      // No click follows: the button acts while the key is down.
      event.preventDefault();
      if (!event.repeat) moveFromKeyboard(direction);
    },
    onKeyUp: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!isHoldKey(event.key)) return;
      event.preventDefault();
      if (keyboardDirectionRef.current === direction) moveFromKeyboard(null);
    },
  });

  const sizeClass = 'h-11 w-11 rounded-xl';
  const focusClass =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ui-focus-ring)]';
  const buttonClass = (direction: CameraPtzDirection) =>
    `flex ${sizeClass} ${focusClass} items-center justify-center border transition-all active:scale-95 ${
      activeDirection === direction
        ? 'border-[color:rgb(var(--ui-accent-rgb)/0.55)] bg-[color:rgb(var(--ui-accent-rgb)/0.20)] text-[color:var(--ui-accent)] shadow-[0_0_22px_rgb(var(--ui-accent-rgb)/0.22)]'
        : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-secondary)] hover:text-[color:var(--ui-text-primary)]'
    }`;

  return (
    <div className="flex w-full justify-center">
      <div
        role="group"
        aria-label={t('camera.ptz.group')}
        aria-describedby={hintId}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={(event) => {
          // Focus left the pad while a key was held: the key-up will land
          // elsewhere, so the camera stops now.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) stopKeyboard();
        }}
        className={`dashboard-content-surface-soft grid grid-cols-3 ${compact ? 'gap-1.5 rounded-xl p-1.5' : 'gap-2 rounded-xl p-2'}`}
      >
        <span id={hintId} className="sr-only">{t('camera.ptz.keyboardHint')}</span>
        <button type="button" className={buttonClass('up_left')} aria-label={t('camera.ptz.upLeft')} {...bindDirection('up_left')}><ArrowUpLeft size={15} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('up')} aria-label={t('camera.ptz.up')} {...bindDirection('up')}><ArrowUp size={16} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('up_right')} aria-label={t('camera.ptz.upRight')} {...bindDirection('up_right')}><ArrowUpRight size={15} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('left')} aria-label={t('camera.ptz.left')} {...bindDirection('left')}><ArrowLeft size={16} aria-hidden="true" /></button>
        <button
          type="button"
          className={`ui-button flex ${sizeClass} ${focusClass} items-center justify-center p-0 text-[color:var(--ui-text-secondary)] transition active:scale-95`}
          aria-label={t('camera.ptz.stop')}
          onClick={() => {
            heldArrowsRef.current.clear();
            keyboardDirectionRef.current = null;
            onDirectionStop();
          }}
        >
          <Square size={14} aria-hidden="true" />
        </button>
        <button type="button" className={buttonClass('right')} aria-label={t('camera.ptz.right')} {...bindDirection('right')}><ArrowRight size={16} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('down_left')} aria-label={t('camera.ptz.downLeft')} {...bindDirection('down_left')}><ArrowDownLeft size={15} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('down')} aria-label={t('camera.ptz.down')} {...bindDirection('down')}><ArrowDown size={16} aria-hidden="true" /></button>
        <button type="button" className={buttonClass('down_right')} aria-label={t('camera.ptz.downRight')} {...bindDirection('down_right')}><ArrowDownRight size={15} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

export default CameraPtzJoystick;
