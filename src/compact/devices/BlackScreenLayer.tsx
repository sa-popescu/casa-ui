import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/I18nProvider';
import { endBlackScreen, useBlackScreen } from './blackScreen';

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

  // Only a touch on the screen ends it, and for good: the camera bar's mode
  // goes off with it, so the screen does not go black again by itself. A tablet sends keys of its own (the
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
      onClick={() => endBlackScreen()}
      onContextMenu={(event) => event.preventDefault()}
    />,
    document.body,
  );
}
