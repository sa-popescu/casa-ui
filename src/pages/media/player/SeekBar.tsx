/**
 * The full player's thin seek bar, with the time gone by and the time left
 * on either side.
 */
import type { CSSProperties } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';
import { useDraft } from './useDraft';

/** `1:04`, or `1:02:03` once an hour is on the clock. */
function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function SeekBar({ group, commands, disabled }: MediaControlProps) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const duration = metadata.duration ?? 0;
  const target = group.targets.seek;
  const position = Math.min(metadata.position ?? 0, duration);
  const { shown, setDraft, commit } = useDraft(position, (value) => {
    if (target) commands.seekEntityPosition(target, value, duration);
  });
  // A live stream (the radio, a channel) has no length: no bar is drawn.
  if (!(duration > 0)) return null;
  const fill = `${(shown / duration) * 100}%`;
  return (
    <div className="cx-player__seek">
      <input
        type="range"
        className="cx-player__range"
        min={0}
        max={duration}
        step={1}
        value={shown}
        disabled={disabled || !target}
        aria-label={t('media.control.progressAria', { name: group.name })}
        aria-valuetext={t('media.progress.elapsed', { position: formatClock(shown), duration: formatClock(duration) })}
        style={{ '--cx-fill': fill } as CSSProperties}
        onChange={(event) => setDraft(Number(event.target.value))}
        onKeyUp={commit}
        onBlur={commit}
      />
      <div className="cx-player__times" aria-hidden="true">
        <span>{formatClock(shown)}</span>
        <span>{`-${formatClock(duration - shown)}`}</span>
      </div>
    </div>
  );
}
