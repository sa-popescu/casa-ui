/**
 * The player card's transport: previous, play or pause, next, shuffle and
 * repeat, or the power button of a player that can only be switched on.
 */
import { Pause, Play, Power, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaControlProps } from '../mediaCommands';
import { CONTROL_BUTTON_CLASS } from './controlButtonClass';
import { MissingValue } from './MissingValue';

export function TransportControls({
  group,
  commands,
  disabled,
  size,
}: MediaControlProps & {
  size: 'hero' | 'compact';
}) {
  const { t } = useI18n();
  const { targets, primary } = group;
  const isPlaying = primary.state === 'playing' || primary.state === 'buffering';
  const iconSize = size === 'hero' ? 20 : 17;

  if (!targets.playback && !targets.previous && !targets.next) {
    // A player that is off can often only be switched on; say nothing more
    // about an idle one, whose missing controls are not news.
    if (targets.power) {
      return (
        <div className={cn('flex items-center gap-2', size === 'hero' && 'justify-center')}>
          <button
            type="button"
            className={CONTROL_BUTTON_CLASS}
            disabled={disabled}
            aria-label={t('compact.detail.turnOn')}
            title={t('compact.detail.turnOn')}
            onClick={() => commands.toggleEntityPower(targets.power as string)}
          >
            <Power size={iconSize} />
          </button>
        </div>
      );
    }
    return group.isActive ? <MissingValue label={t('media.control.none')} /> : null;
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-2', size === 'hero' && 'justify-center')}>
      {targets.previous ? (
        <button
          type="button"
          className={CONTROL_BUTTON_CLASS}
          disabled={disabled}
          aria-label={t('media.control.previous')}
          title={t('media.control.previous')}
          onClick={() => commands.previousEntityTrack(targets.previous as string)}
        >
          <SkipBack size={iconSize} />
        </button>
      ) : null}

      {targets.playback ? (
        <button
          type="button"
          className={cn(
            CONTROL_BUTTON_CLASS,
            size === 'hero' && 'h-13 w-13 sm:h-14 sm:w-14',
            !disabled && 'text-[color:var(--ui-accent)]',
          )}
          disabled={disabled}
          aria-label={isPlaying ? t('media.control.pause') : t('media.control.play')}
          title={isPlaying ? t('media.control.pause') : t('media.control.play')}
          onClick={() => commands.toggleEntityPlayback(targets.playback as string)}
        >
          {isPlaying ? <Pause size={iconSize + 3} /> : <Play size={iconSize + 3} />}
        </button>
      ) : null}

      {targets.next ? (
        <button
          type="button"
          className={CONTROL_BUTTON_CLASS}
          disabled={disabled}
          aria-label={t('media.control.next')}
          title={t('media.control.next')}
          onClick={() => commands.nextEntityTrack(targets.next as string)}
        >
          <SkipForward size={iconSize} />
        </button>
      ) : null}

      {targets.shuffle ? (
        <button
          type="button"
          className={cn(CONTROL_BUTTON_CLASS, primary.shuffleEnabled && 'text-[color:var(--ui-accent)]')}
          disabled={disabled}
          aria-label={t('media.control.shuffle')}
          aria-pressed={primary.shuffleEnabled}
          title={t('media.control.shuffle')}
          onClick={() => commands.toggleEntityShuffle(targets.shuffle as string)}
        >
          <Shuffle size={iconSize - 2} />
        </button>
      ) : null}

      {targets.repeat ? (
        <button
          type="button"
          className={cn(CONTROL_BUTTON_CLASS, primary.repeatMode !== 'off' && 'text-[color:var(--ui-accent)]')}
          disabled={disabled}
          aria-label={
            primary.repeatMode === 'one'
              ? t('media.control.repeatOne')
              : primary.repeatMode === 'all'
                ? t('media.control.repeatAll')
                : t('media.control.repeatOff')
          }
          title={t('media.control.repeat')}
          onClick={() => commands.cycleEntityRepeatMode(targets.repeat as string)}
        >
          {primary.repeatMode === 'one' ? <Repeat1 size={iconSize - 2} /> : <Repeat size={iconSize - 2} />}
        </button>
      ) : null}
    </div>
  );
}
