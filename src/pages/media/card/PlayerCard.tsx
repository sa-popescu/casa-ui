/**
 * The player the Media page shows, as a card. While something is loaded it
 * is the full player (`NowPlayingPlayer`); at rest it is an invitation to
 * play: where it sounds, what to do next, the volume.
 */
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaCommands } from '../mediaCommands';
import { MusicExtras } from '../music/MusicExtras';
import { NowPlayingPlayer } from '../player/NowPlayingPlayer';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { MediaArtwork } from './MediaArtwork';
import { MergeNote } from './MergeNote';
import { SourceControl } from './SourceControl';
import { VolumeControl } from './VolumeControl';

const CARD_CLASS = 'media-surface flex min-w-0 flex-col gap-4 p-4';

export function PlayerCard({
  group,
  commands,
  disabled,
  onOpen,
  where,
  moveAction,
  restingActions,
  queueAction,
}: {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
  /** Where the player sounds, said above what plays. */
  where?: ReactNode;
  /** Brings here what plays on another player, when that can be done. */
  moveAction?: ReactNode;
  /** What to do next, shown while the player rests with nothing loaded. */
  restingActions?: ReactNode;
  /** Opens the queue, for a Music Assistant player. */
  queueAction?: ReactNode;
  onOpen?: (entityId: string) => void;
}) {
  const { t } = useI18n();
  const openDetail = onOpen ? () => onOpen(group.primary.entityId) : undefined;
  // A player with nothing loaded gets an invitation, not a row of readings
  // that are not there.
  const resting = !group.isActive && !group.primary.metadata.title;

  if (!resting) {
    return (
      <NowPlayingPlayer
        group={group}
        commands={commands}
        disabled={disabled}
        onOpen={onOpen}
        where={where}
        moveAction={moveAction}
        actions={<MusicExtras group={group} disabled={disabled} queueAction={queueAction} look="icons" />}
        source={<SourceControl group={group} commands={commands} disabled={disabled} />}
      />
    );
  }

  const artwork = <MediaArtwork group={group} size="hero" />;

  return (
    <article
      className={cn(CARD_CLASS, 'items-center p-5 text-center sm:gap-5 sm:p-6')}
      data-testid={`media-card-${group.id}`}
      aria-label={group.name}
    >
      {/* The card's one way into the detail: room, source and speaker groups. */}
      {openDetail ? (
        <button
          type="button"
          onClick={openDetail}
          className={cn(
            'flex min-h-11 min-w-0 gap-4 rounded-[var(--ui-radius-tile)] text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ui-focus-ring)]',
            'w-full justify-center',
          )}
          aria-label={t('compact.media.openPlayer', { name: group.name })}
        >
          {artwork}
        </button>
      ) : (
        <div className={cn('flex min-w-0 gap-4', 'w-full justify-center')}>{artwork}</div>
      )}

      <div className={cn('flex min-w-0 flex-col gap-3', 'w-full max-w-xl')}>
        <div className="flex min-w-0 flex-col gap-1">
          {where}
          <h3 className="mt-2 text-2xl font-semibold leading-snug text-[color:var(--ui-text-primary)]">
            {t('media.nowPlaying.emptyTitle')}
          </h3>
          <p className="text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">{t('media.player.restingHint')}</p>
          {restingActions}
          {moveAction ? <div className="cx-radio__targets mt-2 justify-center-safe">{moveAction}</div> : null}
        </div>
        {/* The slider keeps its own left-to-right reading in the centred card. */}
        <div className="text-left">
          <VolumeControl group={group} commands={commands} disabled={disabled} />
        </div>
        <MergeNote group={group} />
      </div>
    </article>
  );
}
