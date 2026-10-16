import type { MouseEvent, ReactNode } from 'react';
import { Music2, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { RadioVolumeSlider } from '../radio/RadioVolumeSlider';
import './nowPlaying.css';

export type NowPlayingToggle = 'play' | 'pause' | 'stop';

export type NowPlayingCardProps = {
  // screensaver: the cover large, read from across the room. strip: one row
  // under a picture (the baby monitor), with the volume.
  variant: 'screensaver' | 'strip';
  // What the region is, for a screen reader.
  label: string;
  title: string;
  // The artist and where it sounds, already put together.
  detail: string | null;
  cover: string | null;
  disabled: boolean;
  toggle: NowPlayingToggle;
  toggleLabel: string;
  onToggle: () => void;
  // Absent where the player has no previous or next (a radio station).
  previous?: { label: string; onPress: () => void };
  next?: { label: string; onPress: () => void };
  volume?: { label: string; value: number; onChange: (value: number) => void };
  // The cover and the words open the player in full (the camera bar's sheet).
  open?: { label: string; onPress: () => void };
};

const TOGGLE_ICON = { play: Play, pause: Pause, stop: Square } as const;

/**
 * One player in small: its cover, what it plays, and the fewest controls.
 * A press on a control stays with the control, so the screensaver under it
 * does not take it for a wake.
 */
export function NowPlayingCard({
  variant,
  label,
  title,
  detail,
  cover,
  disabled,
  toggle,
  toggleLabel,
  onToggle,
  previous,
  next,
  volume,
  open,
}: NowPlayingCardProps) {
  const large = variant === 'screensaver';
  const iconSize = large ? 26 : 18;
  const ToggleIcon = TOGGLE_ICON[toggle];
  const press = (action: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    action();
  };
  const control = (key: string, name: string, onPress: () => void, icon: ReactNode, main = false) => (
    <button
      key={key}
      type="button"
      className={main ? 'cx-now-playing__button cx-now-playing__button--main' : 'cx-now-playing__button'}
      disabled={disabled}
      onClick={press(onPress)}
      aria-label={name}
      title={name}
    >
      {icon}
    </button>
  );

  const summary = (
    <>
      <span className="cx-now-playing__cover" aria-hidden="true">
        {cover ? <img src={cover} alt="" draggable={false} /> : <Music2 size={large ? 56 : 20} />}
      </span>
      <span className="cx-now-playing__text">
        <span className="cx-now-playing__title">{title}</span>
        {detail ? <span className="cx-now-playing__detail">{detail}</span> : null}
      </span>
    </>
  );

  return (
    <div className={`cx-now-playing cx-now-playing--${variant}`} role="region" aria-label={label} data-testid="now-playing-card">
      {open ? (
        <button
          type="button"
          className="cx-now-playing__open"
          onClick={press(open.onPress)}
          aria-label={`${open.label}: ${title}`}
          data-testid="now-playing-open"
        >
          {summary}
        </button>
      ) : (
        summary
      )}
      {volume ? (
        // A player is sent its new level once, when the slider is let go.
        <RadioVolumeSlider
          className="cx-now-playing__volume"
          value={volume.value}
          live={false}
          label={volume.label}
          onChange={(value, options) => {
            if (options?.final) volume.onChange(value);
          }}
        />
      ) : null}
      <span className="cx-now-playing__controls">
        {previous
          ? control('previous', previous.label, previous.onPress, <SkipBack size={iconSize} fill="currentColor" aria-hidden="true" />)
          : null}
        {control('toggle', toggleLabel, onToggle, <ToggleIcon size={iconSize} fill="currentColor" aria-hidden="true" />, true)}
        {next ? control('next', next.label, next.onPress, <SkipForward size={iconSize} fill="currentColor" aria-hidden="true" />) : null}
      </span>
    </div>
  );
}
