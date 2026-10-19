import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/I18nProvider';
import { setBlackScreen, useBlackScreen, useBlackScreenMode } from './blackScreen';

// Keys that are not someone at the screen: a tablet's volume and media keys
// (some Android browsers send the volume keys with no name, as codes 24 and
// 25; Windows as 173 to 175), and a modifier on its own.
// They do what they do (the baby's sound goes up) and the screen stays black.
const PASSING_KEYS: ReadonlySet<string> = new Set([
  'AudioVolumeUp',
  'AudioVolumeDown',
  'AudioVolumeMute',
  'VolumeUp',
  'VolumeDown',
  'VolumeMute',
  'MediaPlayPause',
  'MediaPlay',
  'MediaPause',
  'MediaStop',
  'MediaTrackNext',
  'MediaTrackPrevious',
  'Shift',
  'Control',
  'Alt',
  'Meta',
]);
const PASSING_KEY_CODES: ReadonlySet<number> = new Set([24, 25, 164, 173, 174, 175, 179]);

// In the camera's black screen mode, a tap shows the picture this long after
// the last touch, then the screen goes black again by itself.
export const BLACK_SCREEN_PEEK_MS = 20_000;
const PEEK_ACTIVITY = ['pointerdown', 'keydown', 'wheel'] as const;

export function isPassingKey(event: Pick<KeyboardEvent, 'key' | 'keyCode'>): boolean {
  return PASSING_KEYS.has(event.key) || PASSING_KEY_CODES.has(event.keyCode);
}

/**
 * The black screen itself (see blackScreen.ts), over every page, the baby
 * monitor and the screensaver included. Mounted once at the top of the app,
 * so it works on the baby monitor loaded on its own. Whatever plays under it
 * (the baby's sound, music) goes on.
 */
export function BlackScreenLayer() {
  const { t } = useI18n();
  const black = useBlackScreen();
  const mode = useBlackScreenMode();

  // The mode's peek: black again a while after the last touch.
  useEffect(() => {
    if (black || !mode) return undefined;
    let timer = window.setTimeout(() => setBlackScreen(true), BLACK_SCREEN_PEEK_MS);
    const restart = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBlackScreen(true), BLACK_SCREEN_PEEK_MS);
    };
    PEEK_ACTIVITY.forEach((type) => window.addEventListener(type, restart, { capture: true, passive: true }));
    return () => {
      window.clearTimeout(timer);
      PEEK_ACTIVITY.forEach((type) => window.removeEventListener(type, restart, { capture: true }));
    };
  }, [black, mode]);

  // Only a touch on the screen ends it. A tablet sends keys of its own (the
  // wake key of its presence or proximity sensor, a cover opening), which
  // lit the screen up whenever someone walked by: a key never wakes it, and
  // goes no further than the black screen so it presses nothing under it.
  useEffect(() => {
    if (!black) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (isPassingKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [black]);

  if (!black || typeof document === 'undefined') return null;
  return createPortal(
    <button
      type="button"
      data-testid="device-black-screen"
      className="fixed inset-0 z-1085 cursor-default bg-black"
      aria-label={t('devices.overlay.black')}
      onClick={() => setBlackScreen(false)}
      onContextMenu={(event) => event.preventDefault()}
    />,
    document.body,
  );
}
