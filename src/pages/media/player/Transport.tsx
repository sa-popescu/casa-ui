/**
 * The full player's transport: shuffle, previous, one large play button,
 * next and repeat, each drawn only when the player takes it.
 */
import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';

export function Transport({ group, commands, disabled }: MediaControlProps) {
  const { t } = useI18n();
  const { targets, primary } = group;
  const playing = primary.state === 'playing' || primary.state === 'buffering';
  const repeatLabel =
    primary.repeatMode === 'one'
      ? t('media.control.repeatOne')
      : primary.repeatMode === 'all'
        ? t('media.control.repeatAll')
        : t('media.control.repeatOff');
  return (
    <div className="cx-player__transport">
      {targets.shuffle ? (
        <button
          type="button"
          className="cx-player__control"
          disabled={disabled}
          aria-label={t('media.control.shuffle')}
          aria-pressed={primary.shuffleEnabled}
          title={t('media.control.shuffle')}
          onClick={() => commands.toggleEntityShuffle(targets.shuffle as string)}
        >
          <Shuffle size={18} aria-hidden="true" />
        </button>
      ) : null}
      {targets.previous ? (
        <button
          type="button"
          className="cx-player__control cx-player__control--skip"
          disabled={disabled}
          aria-label={t('media.control.previous')}
          title={t('media.control.previous')}
          onClick={() => commands.previousEntityTrack(targets.previous as string)}
        >
          <SkipBack size={24} fill="currentColor" aria-hidden="true" />
        </button>
      ) : null}
      {targets.playback ? (
        <button
          type="button"
          className="cx-player__play"
          disabled={disabled}
          aria-label={playing ? t('media.control.pause') : t('media.control.play')}
          title={playing ? t('media.control.pause') : t('media.control.play')}
          onClick={() => commands.toggleEntityPlayback(targets.playback as string)}
        >
          {playing ? <Pause size={28} fill="currentColor" aria-hidden="true" /> : <Play size={28} fill="currentColor" aria-hidden="true" />}
        </button>
      ) : null}
      {targets.next ? (
        <button
          type="button"
          className="cx-player__control cx-player__control--skip"
          disabled={disabled}
          aria-label={t('media.control.next')}
          title={t('media.control.next')}
          onClick={() => commands.nextEntityTrack(targets.next as string)}
        >
          <SkipForward size={24} fill="currentColor" aria-hidden="true" />
        </button>
      ) : null}
      {targets.repeat ? (
        <button
          type="button"
          className="cx-player__control"
          disabled={disabled}
          aria-label={repeatLabel}
          aria-pressed={primary.repeatMode !== 'off'}
          title={t('media.control.repeat')}
          onClick={() => commands.cycleEntityRepeatMode(targets.repeat as string)}
        >
          {primary.repeatMode === 'one' ? <Repeat1 size={18} aria-hidden="true" /> : <Repeat size={18} aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}
