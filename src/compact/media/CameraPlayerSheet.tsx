import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { RadioMiniPlayer } from '../radio/RadioMiniPlayer';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import { RadioSection } from '../radio/RadioSection';
import { BabyMonitorPlayerStrip } from './BabyMonitorPlayerStrip';
import { closePlayerSheet, usePlayerSheetOpen } from './playerSheet';
import './cameraPlayerSheet.css';

type CameraPlayerSheetProps = {
  connected: boolean;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
};

/**
 * The player over a camera's picture, opened from the camera's bar: what
 * plays, then where to play and every station, as on the Radio page. It
 * stands in the middle of the picture, between the camera's title and its
 * bar, the camera goes on around it, and its X (or Escape) brings the whole
 * picture back. Drawn by the board, where the
 * radio and the devices are, above the baby monitor.
 */
export function CameraPlayerSheet({ connected, callService }: CameraPlayerSheetProps) {
  const { t } = useI18n();
  const open = usePlayerSheetOpen();
  const radio = useRadioPlayer();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    // Escape closes the sheet only, not the camera view under it.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closePlayerSheet();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;
  const radioShown = Boolean(radio?.station && radio.status !== 'idle');
  return createPortal(
    <div className="cx-player-sheet-frame">
      <section
        className="cx-player-sheet"
        role="dialog"
        aria-modal="false"
        aria-label={t('camera.player.title')}
        data-testid="camera-player-sheet"
      >
        <header className="cx-player-sheet__header">
          <h2 className="cx-player-sheet__title">{t('camera.player.title')}</h2>
          <button
            ref={closeRef}
            type="button"
            className="cx-player-sheet__close"
            onClick={closePlayerSheet}
            aria-label={t('camera.player.close')}
            title={t('camera.player.close')}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="cx-player-sheet__body">
          {radioShown ? (
            <RadioMiniPlayer inline />
          ) : (
            <div className="cx-player-sheet__music">
              <BabyMonitorPlayerStrip connected={connected} callService={callService} />
            </div>
          )}
          <RadioSection />
        </div>
      </section>
    </div>,
    document.body,
  );
}
