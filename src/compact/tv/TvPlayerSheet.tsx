import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Maximize,
  Minimize,
  PictureInPicture2,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { TvChannelLogo } from './TvChannelLogo';
import type { TvChannel, TvOnAir } from './tvModel';
import type { TvRelay } from './tvRelay';
import { useModalDialog } from './useModalDialog';
import { FINAL_TV_FAILURES, useTvPlayback, type TvPlaybackFailure } from './useTvPlayback';
import { useVideoPresentation } from './useVideoPresentation';

const FAILURE_MESSAGES: Record<TvPlaybackFailure, TranslationKey> = {
  offline: 'compact.tv.player.errorOffline',
  not_installed: 'compact.tv.notInstalled',
  stopped: 'compact.tv.stopped',
  unreachable: 'compact.tv.unreachable',
  channel: 'compact.tv.player.errorChannel',
  drm: 'compact.tv.player.errorDrm',
  'drm-unsupported': 'compact.tv.player.errorDrmUnsupported',
  'protected-here': 'compact.tv.player.errorProtectedHere',
  browser: 'compact.tv.player.errorBrowser',
  playback: 'compact.tv.player.errorPlayback',
};

type TvPlayerSheetProps = {
  channel: TvChannel;
  relay: TvRelay;
  onAir: TvOnAir;
  canStep: boolean;
  onStep: (step: 1 | -1) => void;
  onClose: () => void;
  onStarted: () => void;
};

/**
 * The player: a 16:9 black screen with the channel, what is on, and channel
 * up and down. Full screen on phones, a centred window from 768 px. Closing it
 * stops the stream.
 */
export function TvPlayerSheet({ channel, relay, onAir, canStep, onStep, onClose, onStarted }: TvPlayerSheetProps) {
  const { t, formatDate } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playback = useTvPlayback({ videoRef, relay, slug: channel.slug, clear: channel.clear === true, onStarted });
  const presentation = useVideoPresentation(frameRef, videoRef);

  useModalDialog(dialogRef, {
    onClose,
    onKey: (event) => {
      if (canStep && (event.key === 'ArrowUp' || event.key === 'PageUp')) onStep(-1);
      else if (canStep && (event.key === 'ArrowDown' || event.key === 'PageDown')) onStep(1);
      else if (event.key === 'f' && presentation.canFullscreen) presentation.toggleFullscreen();
      else if (event.key === 'm') presentation.toggleMuted();
      else return false;
      return true;
    },
  });

  const time = (value: number) => formatDate(value, { hour: '2-digit', minute: '2-digit' });
  const busy = playback.status === 'loading' || playback.status === 'recovering';

  return createPortal(
    <>
      <div className="cx-tv-scrim" onClick={onClose} aria-hidden="true" />
      <section
        ref={dialogRef}
        className="cx-tv-player"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div ref={frameRef} className="cx-tv-player__frame" data-fullscreen={presentation.isFullscreen || undefined}>
          <video ref={videoRef} className="cx-tv-player__video" playsInline aria-label={channel.name} />
          {busy ? (
            <div className="cx-tv-player__overlay" role="status">
              <span className="cx-tv-spinner" aria-hidden="true" />
              <span>
                {playback.status === 'recovering'
                  ? t('compact.tv.player.recovering')
                  : t('compact.tv.player.loading', { name: channel.name })}
              </span>
            </div>
          ) : null}
          {playback.status === 'needs-tap' ? (
            <button type="button" className="cx-tv-player__overlay cx-tv-player__tap" onClick={playback.resume}>
              <span className="cx-tv-player__tap-icon" aria-hidden="true">
                <Play size={28} fill="currentColor" />
              </span>
              {t('compact.tv.player.tapToPlay')}
            </button>
          ) : null}
          {playback.status === 'error' && playback.failure ? (
            <div className="cx-tv-player__overlay" role="alert">
              <p className="cx-tv-player__message">{t(FAILURE_MESSAGES[playback.failure])}</p>
              {!FINAL_TV_FAILURES.has(playback.failure) ? (
                <button type="button" className="cx-tv-button" onClick={playback.retry}>
                  <RotateCcw size={16} aria-hidden="true" />
                  {t('compact.tv.retry')}
                </button>
              ) : null}
            </div>
          ) : null}
          {presentation.isFullscreen ? (
            <button
              type="button"
              className="cx-icon-button cx-tv-player__leave-fullscreen"
              onClick={presentation.toggleFullscreen}
              aria-label={t('compact.tv.player.exitFullscreen')}
            >
              <Minimize size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <header className="cx-tv-player__bar">
          <TvChannelLogo channel={channel} />
          <div className="cx-tv-player__titles">
            <h2 id={titleId} className="cx-tv-player__name">{channel.name}</h2>
            <span className="cx-tv-player__now">
              {onAir.now
                ? `${onAir.now.title} · ${time(onAir.now.start)}–${time(onAir.now.stop)}`
                : t('compact.tv.noGuide')}
            </span>
            {onAir.progress !== null ? (
              <span className="cx-tv-progress" aria-hidden="true">
                <span style={{ width: `${Math.round(onAir.progress * 100)}%` }} />
              </span>
            ) : null}
            {onAir.next ? (
              <span className="cx-tv-player__next">
                {t('compact.tv.next', { time: time(onAir.next.start), title: onAir.next.title })}
              </span>
            ) : null}
          </div>
          <button type="button" className="cx-icon-button" onClick={onClose} aria-label={t('compact.tv.player.close')}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="cx-tv-player__controls" role="group" aria-label={t('compact.tv.player.controls')}>
          <button type="button" className="cx-icon-button" disabled={!canStep} onClick={() => onStep(-1)} aria-label={t('compact.tv.player.previous')} title={t('compact.tv.player.previous')}>
            <ChevronUp size={20} aria-hidden="true" />
          </button>
          <button type="button" className="cx-icon-button" disabled={!canStep} onClick={() => onStep(1)} aria-label={t('compact.tv.player.next')} title={t('compact.tv.player.next')}>
            <ChevronDown size={20} aria-hidden="true" />
          </button>
          <span className="cx-tv-player__spacer" />
          <button type="button" className="cx-icon-button" onClick={presentation.toggleMuted} aria-pressed={presentation.isMuted} aria-label={t('compact.tv.player.mute')} title={t('compact.tv.player.mute')}>
            {presentation.isMuted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
          </button>
          {presentation.canPictureInPicture ? (
            <button type="button" className="cx-icon-button" onClick={presentation.togglePictureInPicture} aria-pressed={presentation.isPictureInPicture} aria-label={t('compact.tv.player.pip')} title={t('compact.tv.player.pip')}>
              <PictureInPicture2 size={18} aria-hidden="true" />
            </button>
          ) : null}
          {presentation.canFullscreen ? (
            <button type="button" className="cx-icon-button" onClick={presentation.toggleFullscreen} aria-label={t('compact.tv.player.fullscreen')} title={t('compact.tv.player.fullscreen')}>
              <Maximize size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </section>
    </>,
    document.body,
  );
}
