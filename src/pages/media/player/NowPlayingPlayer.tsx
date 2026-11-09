import type { ReactNode } from 'react';
import { Music2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaCommands } from '../mediaCommands';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { SeekBar } from './SeekBar';
import { Transport } from './Transport';
import { useCover } from './useCover';
import { Volume } from './Volume';
import './nowPlayingPlayer.css';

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
