/**
 * The player card's volume: the mute button and the slider, or the level
 * alone for a player that reports it without taking it.
 */
import { Volume2, VolumeX } from 'lucide-react';
import { RangeField } from '../../../compact/detail/DetailParts';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';
import { CONTROL_BUTTON_CLASS } from './controlButtonClass';
import { MissingValue } from './MissingValue';

export function VolumeControl({ group, commands, disabled }: MediaControlProps) {
  const { t, formatNumber } = useI18n();
  const { targets, primary } = group;
  const volumeLevel = primary.metadata.volumeLevel;

  if (!targets.volume && !targets.mute) {
    return null;
  }

  // A slider parked at zero would read as a measured volume. When the player
  // reports none, the row says so instead, but only while it plays.
  if (volumeLevel === undefined) {
    if (!group.isActive) return null;
    return (
      <div className="flex items-center gap-3">
        <Volume2 size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
        <MissingValue label={t('media.card.volumeMissing')} />
      </div>
    );
  }

  const isMuted = primary.metadata.volumeMuted === true;
  const formatPercent = (value: number) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`;

  return (
    <div className="flex items-end gap-3">
      {targets.mute ? (
        <button
          type="button"
          className={CONTROL_BUTTON_CLASS}
          disabled={disabled}
          aria-label={isMuted ? t('media.control.unmute') : t('media.control.mute')}
          aria-pressed={isMuted}
          title={isMuted ? t('media.control.unmute') : t('media.control.mute')}
          onClick={() => commands.toggleEntityMute(targets.mute as string)}
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      ) : null}

      {targets.volume ? (
        // Follows the finger and sends one command on release.
        <div className="min-w-0 flex-1">
          <RangeField
            label={t('media.control.volume')}
            ariaLabel={t('media.control.volumeAria', { name: group.name })}
            value={volumeLevel}
            format={formatPercent}
            disabled={disabled}
            onCommit={(value) => commands.setEntityVolume(targets.volume as string, value)}
          />
        </div>
      ) : (
        <span className="flex min-h-11 items-center gap-2 text-[0.8125rem] font-semibold text-[color:var(--ui-text-secondary)]">
          {t('media.control.volume')}
          <span className="tabular-nums text-[color:var(--ui-text-primary)]">{formatPercent(volumeLevel)}</span>
        </span>
      )}
    </div>
  );
}
