/**
 * The player card's progress: a seek slider, a plain bar for a player that
 * cannot seek, or a line saying no position was reported.
 */
import { RangeField } from '../../../compact/detail/DetailParts';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';
import { MissingValue } from './MissingValue';

/** `1:04`, or `1:02:03` once an hour is on the clock. */
function formatClock(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

export function ProgressRow({ group, commands, disabled }: MediaControlProps) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const duration = metadata.duration;

  // No duration means no honest progress. Home Assistant reports neither for
  // a live channel or a radio stream, and a bar drawn anyway would be fiction.
  if (duration === undefined || !(duration > 0)) {
    return <MissingValue label={t('media.card.positionMissing')} />;
  }

  const position = Math.min(metadata.position ?? 0, duration);
  const seekTarget = group.targets.seek;
  const formatElapsed = (value: number) =>
    t('media.progress.elapsed', { position: formatClock(value), duration: formatClock(duration) });

  if (seekTarget) {
    return (
      <RangeField
        label={t('media.control.position')}
        ariaLabel={t('media.control.progressAria', { name: group.name })}
        value={position}
        max={duration}
        format={formatElapsed}
        disabled={disabled}
        // The position moves with the clock; only a new report from Home
        // Assistant lets go of where the slider was dropped.
        settleKey={metadata.positionUpdatedAt}
        onCommit={(value) => commands.seekEntityPosition(seekTarget, value, duration)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--ui-fill-tertiary)]">
        <div
          className="h-full rounded-full bg-[color:var(--ui-accent)]"
          style={{ width: `${group.primary.progressPercent}%` }}
        />
      </div>
      <span className="text-[11px] font-medium tabular-nums text-[color:var(--ui-text-tertiary)]">
        {formatElapsed(position)}
      </span>
    </div>
  );
}
