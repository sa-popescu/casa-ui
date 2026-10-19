import React, { type CSSProperties, type ReactNode } from 'react';
import { Music2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { useMediaEntityCommands } from '../../components/dashboard/mainboard/useMediaCommands';
import { largeMusicCover } from '../../compact/music/musicModel';
import { isMusicAssistantCover, useMusicCover } from '../../compact/music/useMusicCover';
import { useI18n } from '../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from './mediaSurfaceModel';
import './nowPlayingPlayer.css';

type MediaCommands = ReturnType<typeof useMediaEntityCommands>;

type NowPlayingPlayerProps = {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
  // The cover opens the player's detail: its room, source and speaker groups.
  onOpen?: (entityId: string) => void;
  // Where it sounds, above what plays.
  where?: ReactNode;
  // Brings here what plays on another player.
  moveAction?: ReactNode;
  // The favourite, similar tracks and the queue, beside the volume.
  actions?: ReactNode;
  // The player's input, for a player that has several.
  source?: ReactNode;
};

/** `1:04`, or `1:02:03` once an hour is on the clock. */
function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

// The cover, through the integration's relay when Music Assistant has it on
// its own local address, which a page opened over https cannot load.
function useCover(group: MediaSurfaceGroup) {
  const { metadata } = group.primary;
  const relayedPlayer = isMusicAssistantCover(metadata.imageUrl) ? group.primary.entityId : null;
  const relayed = useMusicCover(relayedPlayer, metadata.title);
  const url = relayedPlayer ? largeMusicCover(relayed) : metadata.imageUrl;
  const [failed, setFailed] = React.useState<string | null>(null);
  return { url: url && url !== failed ? url : null, onError: () => setFailed(url ?? null) };
}

// A thin slider that follows the finger and sends one command when let go,
// wherever the finger is lifted (it often leaves the thin track).
function useDraft(value: number, onCommit: (value: number) => void) {
  const [draft, setDraftState] = React.useState<number | null>(null);
  const draftRef = React.useRef<number | null>(null);
  const onCommitRef = React.useRef(onCommit);
  onCommitRef.current = onCommit;
  const commit = React.useCallback(() => {
    const pending = draftRef.current;
    if (pending === null) return;
    draftRef.current = null;
    setDraftState(null);
    onCommitRef.current(pending);
  }, []);
  const setDraft = (next: number) => {
    if (draftRef.current === null) window.addEventListener('pointerup', commit, { once: true });
    draftRef.current = next;
    setDraftState(next);
  };
  React.useEffect(() => () => window.removeEventListener('pointerup', commit), [commit]);
  return { shown: draft ?? value, setDraft, commit };
}

function SeekBar({ group, commands, disabled }: Pick<NowPlayingPlayerProps, 'group' | 'commands' | 'disabled'>) {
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

function Transport({ group, commands, disabled }: Pick<NowPlayingPlayerProps, 'group' | 'commands' | 'disabled'>) {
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

function Volume({ group, commands, disabled }: Pick<NowPlayingPlayerProps, 'group' | 'commands' | 'disabled'>) {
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

/**
 * The player in full, as music apps draw it: the cover large (its colours
 * washed behind the whole card), what plays in large type, a thin seek bar
 * with the time on both sides, the transport around one large play button,
 * then the favourite, similar tracks and the queue beside the volume. Side by
 * side on a wide screen, one column on a phone.
 */
export function NowPlayingPlayer({ group, commands, disabled, onOpen, where, moveAction, actions, source }: NowPlayingPlayerProps) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const cover = useCover(group);
  const details = [metadata.albumName, metadata.channel, metadata.playlist, metadata.appName, metadata.source].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  const art = cover.url ? (
    <img src={cover.url} alt={t('media.card.artworkAlt', { title: metadata.title ?? group.name })} onError={cover.onError} draggable={false} />
  ) : (
    <Music2 size={64} strokeWidth={1.4} aria-hidden="true" />
  );

  return (
    <div className="cx-player-frame">
      <article className="cx-player" aria-label={group.name} data-testid={`media-card-${group.id}`}>
        {cover.url ? (
          <div className="cx-player__backdrop" style={{ backgroundImage: `url("${cover.url}")` }} aria-hidden="true" />
        ) : null}
        {onOpen ? (
          <button
            type="button"
            className="cx-player__art"
            onClick={() => onOpen(group.primary.entityId)}
            aria-label={t('compact.media.openPlayer', { name: group.name })}
          >
            {art}
          </button>
        ) : (
          <div className="cx-player__art">{art}</div>
        )}

        <div className="cx-player__body">
          {where ? <div className="cx-player__where">{where}</div> : null}
          <div className="cx-player__titles">
            <span className="cx-player__state">{group.primary.displayStateLabel}</span>
            <h3 className="cx-player__title">{metadata.title ?? group.name}</h3>
            {metadata.artist ? <p className="cx-player__artist">{metadata.artist}</p> : null}
            {details.length > 0 ? <p className="cx-player__meta">{details.join(' · ')}</p> : null}
          </div>
          <SeekBar group={group} commands={commands} disabled={disabled} />
          <Transport group={group} commands={commands} disabled={disabled} />
          <div className="cx-player__footer">
            {actions ? <div className="cx-player__actions">{actions}</div> : null}
            <Volume group={group} commands={commands} disabled={disabled} />
          </div>
          {source}
          {moveAction ? <div className="cx-player__move">{moveAction}</div> : null}
        </div>
      </article>
    </div>
  );
}
