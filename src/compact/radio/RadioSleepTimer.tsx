import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Moon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { SLEEP_TIMER_MINUTES, sleepMinutesLeft } from './radioModel';

// The minutes left are shown rounded up; this often is enough to keep them right.
const CLOCK_TICK_MS = 5_000;

/**
 * The sleep timer button of the mini player and its menu (15 to 90 minutes,
 * or off). While a timer runs the button shows the minutes left. The menu
 * opens above the button (the mini player sits at the bottom of the screen)
 * or below it (the Radio page shows the player at the top).
 */
export function RadioSleepTimer({ placement = 'above' }: { placement?: 'above' | 'below' }) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const sleepTimer = radio?.sleepTimer ?? null;

  useEffect(() => {
    if (!sleepTimer) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, [sleepTimer]);

  // Open: focus the chosen time (or the first) and close on a tap elsewhere.
  useEffect(() => {
    if (!open) return undefined;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []);
    (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  if (!radio) return null;

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const choose = (minutes: number | null) => {
    radio.setSleepTimer(minutes);
    close();
  };
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Tab') setOpen(false);
  };

  const minutesLeft = sleepTimer ? Math.max(1, sleepMinutesLeft(sleepTimer.endsAt, now)) : null;
  const label =
    minutesLeft !== null ? t('compact.radio.sleep.active', { count: minutesLeft }) : t('compact.radio.sleep.title');

  return (
    <span className="cx-radio-sleep">
      <button
        ref={buttonRef}
        type="button"
        className="cx-radio-mini__button cx-radio-sleep__button"
        data-active={minutesLeft !== null ? '' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        onClick={() => setOpen((current) => !current)}
      >
        <Moon size={16} aria-hidden="true" />
        {minutesLeft !== null ? (
          <span className="cx-radio-sleep__left" aria-hidden="true">
            {t('compact.radio.sleep.minutes', { count: minutesLeft })}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t('compact.radio.sleep.title')}
          className="cx-radio-sleep__menu"
          data-placement={placement}
          onKeyDown={onMenuKeyDown}
        >
          <span className="cx-radio-sleep__heading" aria-hidden="true">
            {t('compact.radio.sleep.title')}
          </span>
          {SLEEP_TIMER_MINUTES.map((minutes) => {
            const checked = sleepTimer?.minutes === minutes;
            return (
              <button
                key={minutes}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                className="cx-radio-sleep__item"
                onClick={() => choose(minutes)}
              >
                {t('compact.radio.sleep.minutes', { count: minutes })}
                {checked ? <Check size={16} aria-hidden="true" /> : null}
              </button>
            );
          })}
          {sleepTimer ? (
            <button type="button" role="menuitem" tabIndex={-1} className="cx-radio-sleep__item" onClick={() => choose(null)}>
              {t('compact.radio.sleep.off')}
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
