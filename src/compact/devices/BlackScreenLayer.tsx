import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/I18nProvider';
import { isBlackScreenTouchLocked, setBlackScreen, useBlackScreen } from './blackScreen';

/**
 * The black screen itself (see blackScreen.ts), over every page, the baby
 * monitor and the screensaver included. Mounted once at the top of the app,
 * so it works on the baby monitor loaded on its own. Whatever plays under it
 * (the baby's sound, music) goes on.
 */
export function BlackScreenLayer() {
  const { t } = useI18n();
  const black = useBlackScreen();

  // The first key wakes it and goes no further, as on the screensaver; under
  // a touch lock (DeviceOverlays) the keys wake nothing.
  useEffect(() => {
    if (!black) return undefined;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!isBlackScreenTouchLocked()) setBlackScreen(false);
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
