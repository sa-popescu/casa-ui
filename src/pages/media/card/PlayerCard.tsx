/**
 * One player as a card. In large, while something is loaded, it is the full
 * player (`NowPlayingPlayer`); at rest it is an invitation to play. The
 * compact variant is a row-sized card that opens the player's detail.
 */
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaCommands } from '../mediaCommands';
import { MusicExtras } from '../music/MusicExtras';
import { NowPlayingPlayer } from '../player/NowPlayingPlayer';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { MediaArtwork } from './MediaArtwork';
import { MergeNote } from './MergeNote';
import { MetadataLine } from './MetadataLine';
import { MissingValue } from './MissingValue';
import { ProgressRow } from './ProgressRow';
import { SourceControl } from './SourceControl';
import { TransportControls } from './TransportControls';
import { VolumeControl } from './VolumeControl';

const CARD_CLASS = 'media-surface flex min-w-0 flex-col gap-4 p-4';

export function PlayerCard({
  group,
  variant,
  commands,
  disabled,
  showArea = false,
  onOpen,
  where,
  moveAction,
  restingActions,
  queueAction,
}: {
  group: MediaSurfaceGroup;
  variant: 'hero' | 'compact';
  commands: MediaCommands;
  disabled: boolean;
  /** Where the hero card's player sounds, said above what plays. */
  where?: ReactNode;
  /** Brings here what plays on another player, when that can be done. */
  moveAction?: ReactNode;
  /** What to do next, shown while the player rests with nothing loaded. */
  restingActions?: ReactNode;
  /** Opens the queue, for a Music Assistant player. */
  queueAction?: ReactNode;
  /** Off in the room sections, whose heading already names the room. */
  showArea?: boolean;
  onOpen?: (entityId: string) => void;
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const isHero = variant === 'hero';
  const openDetail = onOpen ? () => onOpen(group.primary.entityId) : undefined;
  // What is playing matters only while something plays; an idle player
  // saying "no title reported" was only noise.
  const showMissingTitle = group.isActive;
  // The hero card of a player with nothing loaded: an invitation, not a row
  // of readings that are not there.
  const resting = isHero && !group.isActive && !metadata.title;
  const status = showArea && group.areaName
    ? `${group.areaName} · ${group.primary.displayStateLabel}`
    : group.primary.displayStateLabel;

  if (isHero && !resting) {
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

  const identity = (
    <>
      <MediaArtwork group={group} size={variant} />
      {!isHero ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
          <span className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
            {group.name}
          </span>
          <span className="truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {status}
          </span>
        </span>
      ) : null}
      {!isHero && openDetail ? (
        <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
      ) : null}
    </>
  );

  return (
    <article
      className={cn(CARD_CLASS, isHero && 'items-center p-5 text-center sm:gap-5 sm:p-6')}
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
            isHero ? 'w-full justify-center' : 'items-center',
          )}
          aria-label={t('compact.media.openPlayer', { name: group.name })}
        >
          {identity}
        </button>
      ) : (
        <div className={cn('flex min-w-0 gap-4', isHero ? 'w-full justify-center' : 'items-center')}>
          {identity}
        </div>
      )}

      <div className={cn('flex min-w-0 flex-col gap-3', isHero ? 'w-full max-w-xl' : 'flex-1')}>
        {isHero ? (
          <div className="flex min-w-0 flex-col gap-1">
            {where}
            {resting ? (
              <>
                <h3 className="mt-2 text-2xl font-semibold leading-snug text-[color:var(--ui-text-primary)]">
                  {t('media.nowPlaying.emptyTitle')}
                </h3>
                <p className="text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">{t('media.player.restingHint')}</p>
                {restingActions}
              </>
            ) : (
              <>
                <span className="mt-1 truncate text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                  {group.primary.displayStateLabel}
                </span>
                {/* What plays, as large as the page's own title: on this page it is the headline. */}
                <h3 className="line-clamp-2 text-2xl font-semibold leading-snug text-[color:var(--ui-text-primary)]">
                  {metadata.title ?? group.name}
                </h3>
                {metadata.title || !showMissingTitle ? null : <MissingValue label={t('media.card.titleMissing')} />}
                {metadata.artist ? (
                  <p className="truncate text-base font-medium text-[color:var(--ui-text-secondary)]">
                    {metadata.artist}
                  </p>
                ) : showMissingTitle ? (
                  <MissingValue label={t('media.card.artistMissing')} />
                ) : null}
              </>
            )}
            {moveAction ? <div className="cx-radio__targets mt-2 justify-center-safe">{moveAction}</div> : null}
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-0.5">
            {metadata.title ? (
              <p className="truncate text-sm font-medium text-[color:var(--ui-text-primary)]">
                {metadata.title}
              </p>
            ) : showMissingTitle ? (
              <MissingValue label={t('media.card.titleMissing')} />
            ) : null}
            {metadata.artist ? (
              <p className="truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">
                {metadata.artist}
              </p>
            ) : null}
          </div>
        )}

        {resting ? null : <MetadataLine group={group} />}
        {isHero && !resting ? (
          // The sliders keep their own left-to-right reading in the centred card.
          <div className="text-left">
            <ProgressRow group={group} commands={commands} disabled={disabled} />
          </div>
        ) : null}
        {resting ? null : <TransportControls group={group} commands={commands} disabled={disabled} size={variant} />}
        {isHero && !resting ? <MusicExtras group={group} disabled={disabled} queueAction={queueAction} /> : null}
        <div className={isHero ? 'text-left' : undefined}>
          <VolumeControl group={group} commands={commands} disabled={disabled} />
        </div>
        {isHero && !resting ? <SourceControl group={group} commands={commands} disabled={disabled} /> : null}
        <MergeNote group={group} />
      </div>
    </article>
  );
}
