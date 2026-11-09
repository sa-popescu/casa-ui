/**
 * The full player's volume: the mute button and a thin slider, with the
 * level it reports written beside them.
 */
import type { CSSProperties } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';
import { useDraft } from './useDraft';

export function Volume({ group, commands, disabled }: MediaControlProps) {
  const { t } = useI18n();
  const { targets, primary } = group;
  const level = primary.metadata.volumeLevel;
  const muted = primary.metadata.volumeMuted === true;
  const { shown, setDraft, commit } = useDraft(level ?? 0, (value) => {
    if (targets.volume) commands.setEntityVolume(targets.volume, value);
  });
  if (level === undefined || (!targets.volume && !targets.mute)) return null;
  const VolumeIcon = muted ? VolumeX : Volume2;
  return (
    <div className="cx-player__volume">
      {targets.mute ? (
        <button
          type="button"
          className="cx-player__control"
          disabled={disabled}
          aria-label={muted ? t('media.control.unmute') : t('media.control.mute')}
          aria-pressed={muted}
          title={muted ? t('media.control.unmute') : t('media.control.mute')}
          onClick={() => commands.toggleEntityMute(targets.mute as string)}
        >
          <VolumeIcon size={18} aria-hidden="true" />
        </button>
      ) : (
        <VolumeIcon className="cx-player__volume-icon" size={18} aria-hidden="true" />
      )}
      {targets.volume ? (
        <input
          type="range"
          className="cx-player__range"
          min={0}
          max={100}
          step={1}
          value={shown}
          disabled={disabled}
          aria-label={t('media.control.volumeAria', { name: group.name })}
          aria-valuetext={`${Math.round(shown)}%`}
          style={{ '--cx-fill': `${shown}%` } as CSSProperties}
          onChange={(event) => setDraft(Number(event.target.value))}
          onKeyUp={commit}
          onBlur={commit}
        />
      ) : null}
      <span className="cx-player__volume-value">{`${Math.round(targets.volume ? shown : level)}%`}</span>
    </div>
  );
}
