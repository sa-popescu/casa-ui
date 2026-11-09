/**
 * One player of the house in the list: its name and what it does, and, while
 * it plays and is not the one shown in large, its volume and its pause.
 */
import { MonitorSpeaker, Pause, Play, Speaker, Tv, type LucideIcon } from 'lucide-react';
import { isMusicAssistantCover, useMusicCover } from '../../../compact/music/useMusicCover';
import { RadioVolumeSlider } from '../../../compact/radio/RadioVolumeSlider';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaCommands } from '../mediaCommands';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { ROW_BUTTON_CLASS, ROW_CLASS } from './playerRowClasses';
import { RowCover } from './RowCover';
import { RowText } from './RowText';

const SMALL_CONTROL_CLASS =
  'ui-control inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-35';

function iconOf(deviceClass: string | undefined, mine: boolean): LucideIcon {
  if (mine) return MonitorSpeaker;
  if (deviceClass === 'tv') return Tv;
  return Speaker;
}

export function PlayerRow({
  group,
  mine,
  current,
  commands,
  disabled,
  onSelect,
}: {
  group: MediaSurfaceGroup;
  mine: boolean;
  current: boolean;
  commands: MediaCommands;
  disabled: boolean;
  onSelect: (group: MediaSurfaceGroup) => void;
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const { targets } = group;
  const relayedPlayer = isMusicAssistantCover(metadata.imageUrl) ? group.primary.entityId : null;
  const relayedCover = useMusicCover(relayedPlayer, metadata.title);
  const cover = relayedPlayer ? relayedCover : metadata.imageUrl;

  const label = mine ? t('devices.thisDevice') : group.name;
  const name = group.areaName ? `${label} · ${group.areaName}` : label;
  const playing = group.primary.state === 'playing' || group.primary.state === 'buffering';
  const what = metadata.title ? (metadata.artist ? `${metadata.title} · ${metadata.artist}` : metadata.title) : null;
  const detail = what && group.isActive ? what : group.primary.displayStateLabel;
  // The player shown in large has these controls there already.
  const withControls = group.isActive && !current;
  const volume = metadata.volumeLevel;

  return (
    <li className={cn(ROW_CLASS, current && 'border-[color:var(--ui-text-primary)]')} data-testid={`media-player-row-${group.id}`}>
      <button type="button" className={ROW_BUTTON_CLASS} aria-pressed={current} onClick={() => onSelect(group)}>
        <RowCover url={group.isActive ? cover : null} icon={iconOf(metadata.deviceClass, mine)} />
        <RowText name={name} detail={detail} current={current} />
      </button>
      {withControls ? (
        // On a phone the controls take the row under the name.
        <span className="flex w-full items-center justify-end gap-2 sm:w-auto">
          {targets.volume && volume !== undefined ? (
            <RadioVolumeSlider
              className="h-11 min-w-0 flex-1 cursor-pointer accent-[color:var(--ui-accent)] sm:w-28 sm:flex-none"
              value={volume / 100}
              live={false}
              label={t('media.control.volumeAria', { name })}
              onChange={(value, options) => {
                if (options?.final && !disabled) commands.setEntityVolume(targets.volume as string, Math.round(value * 100));
              }}
            />
          ) : null}
          {targets.playback ? (
            <button
              type="button"
              className={SMALL_CONTROL_CLASS}
              disabled={disabled}
              aria-label={playing ? t('media.players.pause', { name }) : t('media.players.play', { name })}
              title={playing ? t('media.control.pause') : t('media.control.play')}
              onClick={() => commands.toggleEntityPlayback(targets.playback as string)}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}
