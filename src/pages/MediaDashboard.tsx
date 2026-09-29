/**
 * The Media surface.
 *
 * Ordered the way the question is actually asked: what is playing, where it is
 * playing, and what can be done about it. A player that is idle or off never
 * becomes the headline; it waits in its room below.
 *
 * Nothing on this page is invented. Artwork, titles, artists, positions and
 * volumes are drawn only when Home Assistant reported them, and every gap says
 * which reading is missing rather than filling in a placeholder. Commands go
 * through the coordinated transport, so they are no-ops while Home Assistant
 * is unreachable instead of pretending to have worked.
 */
import React from 'react';
import {
  MonitorSpeaker,
  Music2,
  Pause,
  Play,
  Power,
  Radio,
  Repeat,
  Repeat1,
  Send,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Tv,
  Unlink,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import GlassDropdown, { type GlassDropdownOption } from '../components/ui/GlassDropdown';
import GlassSlider from '../components/ui/GlassSlider';
import { useMediaEntityCommands } from '../components/dashboard/mainboard/useMediaCommands';
import { RadioSection } from '../compact/radio/RadioSection';
import { PageActivityButton } from '../compact/shell/ShellActivity';
import type { HaCoordinatedCommandArgs } from '../components/dashboard/mainboard/useMediaCommands';
import { useI18n } from '../i18n/I18nProvider';
import type { HaArea } from '../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../types/ha';
import { normalizeMediaPlayerStateKey } from '../utils/mediaPlayerState';
import {
  buildMediaSurfaceModel,
  resolveTransferTargets,
  type MediaSurfaceGroup,
} from './media/mediaSurfaceModel';

type MediaDashboardProps = {
  haConnected: boolean;
  haStates: MockEntityStateMap;
  haAreas?: HaArea[];
  haEntityRegistry?: HaEntityRegistryEntry[];
  haDeviceRegistry?: HaDeviceRegistryEntry[];
  /** The coordinated command transport owned by the dashboard shell. */
  runHaCoordinatedCommand?: (args: HaCoordinatedCommandArgs) => Promise<boolean>;
  /** Opens a player's detail sheet, where its room can be changed too. */
  onOpenPlayer?: (entityId: string) => void;
};

type MediaCommands = ReturnType<typeof useMediaEntityCommands>;

const HEADER_COMPACT_SCROLL_PX = 48;
const CARD_CLASS = 'media-surface flex min-w-0 flex-col gap-4 p-4 sm:p-5';
const CONTROL_BUTTON_CLASS =
  'liquid-glass-control inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-35';

function cn(...values: Array<string | false | null | undefined>) {
  return twMerge(clsx(values));
}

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

/**
 * A glyph for the kind of box this is. It stands where artwork would be when
 * none was reported, and it is deliberately not artwork: it says the shape of
 * the device, and the caption next to it says the picture is missing.
 */
function resolveDeviceIcon(deviceClass: string | undefined): LucideIcon {
  if (deviceClass === 'tv') return Tv;
  if (deviceClass === 'speaker') return Speaker;
  if (deviceClass === 'receiver') return Radio;
  return MonitorSpeaker;
}

/** A reading Home Assistant did not send. Never a zero, never a dash alone. */
function MissingValue({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('text-xs font-medium text-[color:var(--ui-text-tertiary)]', className)}>
      {label}
    </span>
  );
}

function MediaArtwork({
  group,
  size,
}: {
  group: MediaSurfaceGroup;
  size: 'hero' | 'compact';
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const sizeClass = size === 'hero' ? 'h-40 w-40 sm:h-48 sm:w-48' : 'h-16 w-16';
  const DeviceIcon = resolveDeviceIcon(metadata.deviceClass);

  if (metadata.imageUrl) {
    return (
      <img
        src={metadata.imageUrl}
        alt={t('media.card.artworkAlt', { title: metadata.title ?? group.name })}
        loading="lazy"
        className={cn('media-artwork shrink-0 object-cover', sizeClass)}
      />
    );
  }

  return (
    <div
      className={cn(
        'media-artwork flex shrink-0 flex-col items-center justify-center gap-2 text-[color:var(--ui-text-tertiary)]',
        sizeClass,
      )}
    >
      <DeviceIcon size={size === 'hero' ? 34 : 20} strokeWidth={1.6} />
      {size === 'hero' ? (
        <span className="px-3 text-center text-[10px] font-medium leading-tight">
          {t('media.card.artworkMissing')}
        </span>
      ) : null}
    </div>
  );
}

function TransportControls({
  group,
  commands,
  disabled,
  size,
}: {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
  size: 'hero' | 'compact';
}) {
  const { t } = useI18n();
  const { targets, primary } = group;
  const isPlaying = primary.state === 'playing' || primary.state === 'buffering';
  const iconSize = size === 'hero' ? 20 : 17;

  if (!targets.playback && !targets.previous && !targets.next) {
    // A player that is off can often only be switched on; say nothing more
    // about an idle one, whose missing controls are not news.
    if (targets.power) {
      return (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={CONTROL_BUTTON_CLASS}
            disabled={disabled}
            aria-label={t('compact.detail.turnOn')}
            title={t('compact.detail.turnOn')}
            onClick={() => commands.toggleEntityPower(targets.power as string)}
          >
            <Power size={iconSize} />
          </button>
        </div>
      );
    }
    return group.isActive ? <MissingValue label={t('media.control.none')} /> : null;
  }

  return (
    <div className="flex items-center gap-2">
      {targets.previous ? (
        <button
          type="button"
          className={CONTROL_BUTTON_CLASS}
          disabled={disabled}
          aria-label={t('media.control.previous')}
          title={t('media.control.previous')}
          onClick={() => commands.previousEntityTrack(targets.previous as string)}
        >
          <SkipBack size={iconSize} />
        </button>
      ) : null}

      {targets.playback ? (
        <button
          type="button"
          className={cn(
            CONTROL_BUTTON_CLASS,
            size === 'hero' && 'h-13 w-13 sm:h-14 sm:w-14',
            !disabled && 'text-[color:var(--ui-accent)]',
          )}
          disabled={disabled}
          aria-label={isPlaying ? t('media.control.pause') : t('media.control.play')}
          title={isPlaying ? t('media.control.pause') : t('media.control.play')}
          onClick={() => commands.toggleEntityPlayback(targets.playback as string)}
        >
          {isPlaying ? <Pause size={iconSize + 3} /> : <Play size={iconSize + 3} />}
        </button>
      ) : null}

      {targets.next ? (
        <button
          type="button"
          className={CONTROL_BUTTON_CLASS}
          disabled={disabled}
          aria-label={t('media.control.next')}
          title={t('media.control.next')}
          onClick={() => commands.nextEntityTrack(targets.next as string)}
        >
          <SkipForward size={iconSize} />
        </button>
      ) : null}

      {targets.shuffle ? (
        <button
          type="button"
          className={cn(
            CONTROL_BUTTON_CLASS,
            'h-10 w-10',
            primary.shuffleEnabled && 'text-[color:var(--ui-accent)]',
          )}
          disabled={disabled}
          aria-label={t('media.control.shuffle')}
          aria-pressed={primary.shuffleEnabled}
          title={t('media.control.shuffle')}
          onClick={() => commands.toggleEntityShuffle(targets.shuffle as string)}
        >
          <Shuffle size={iconSize - 2} />
        </button>
      ) : null}

      {targets.repeat ? (
        <button
          type="button"
          className={cn(
            CONTROL_BUTTON_CLASS,
            'h-10 w-10',
            primary.repeatMode !== 'off' && 'text-[color:var(--ui-accent)]',
          )}
          disabled={disabled}
          aria-label={
            primary.repeatMode === 'one'
              ? t('media.control.repeatOne')
              : primary.repeatMode === 'all'
                ? t('media.control.repeatAll')
                : t('media.control.repeatOff')
          }
          title={t('media.control.repeat')}
          onClick={() => commands.cycleEntityRepeatMode(targets.repeat as string)}
        >
          {primary.repeatMode === 'one' ? <Repeat1 size={iconSize - 2} /> : <Repeat size={iconSize - 2} />}
        </button>
      ) : null}
    </div>
  );
}

function VolumeControl({
  group,
  commands,
  disabled,
}: {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
}) {
  const { t } = useI18n();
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

  return (
    <div className="flex items-center gap-3">
      {targets.mute ? (
        <button
          type="button"
          className={cn(CONTROL_BUTTON_CLASS, 'h-10 w-10')}
          disabled={disabled}
          aria-label={isMuted ? t('media.control.unmute') : t('media.control.mute')}
          aria-pressed={isMuted}
          title={isMuted ? t('media.control.unmute') : t('media.control.mute')}
          onClick={() => commands.toggleEntityMute(targets.mute as string)}
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      ) : (
        <Volume2 size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
      )}

      {targets.volume ? (
        <GlassSlider
          className="min-w-0 flex-1"
          variant="compact"
          min={0}
          max={100}
          value={volumeLevel}
          disabled={disabled}
          aria-label={t('media.control.volumeAria', { name: group.name })}
          onChange={(event) =>
            commands.setEntityVolume(targets.volume as string, Number(event.target.value))
          }
        />
      ) : null}

      <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-[color:var(--ui-text-secondary)]">
        {volumeLevel}%
      </span>
    </div>
  );
}

function ProgressRow({
  group,
  commands,
  disabled,
}: {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;

  // No duration means no honest progress. Home Assistant reports neither for
  // a live channel or a radio stream, and a bar drawn anyway would be fiction.
  if (!(metadata.duration > 0)) {
    return <MissingValue label={t('media.card.positionMissing')} />;
  }

  const position = metadata.position ?? 0;
  const seekTarget = group.targets.seek;

  return (
    <div className="flex flex-col gap-1.5">
      {seekTarget ? (
        <GlassSlider
          variant="compact"
          min={0}
          max={metadata.duration}
          value={position}
          disabled={disabled}
          aria-label={t('media.control.progressAria', { name: group.name })}
          onChange={(event) =>
            commands.seekEntityPosition(seekTarget, Number(event.target.value), metadata.duration)
          }
        />
      ) : (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--ui-fill-tertiary)]">
          <div
            className="h-full rounded-full bg-[color:var(--ui-accent)]"
            style={{ width: `${group.primary.progressPercent}%` }}
          />
        </div>
      )}
      <span className="text-[11px] font-medium tabular-nums text-[color:var(--ui-text-tertiary)]">
        {t('media.progress.elapsed', {
          position: formatClock(position),
          duration: formatClock(metadata.duration),
        })}
      </span>
    </div>
  );
}

function SourceControl({
  group,
  commands,
  disabled,
}: {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const { targets, primary } = group;

  if (!targets.source) {
    return null;
  }

  const options: GlassDropdownOption[] = primary.metadata.sourceList.map((source) => ({
    id: source,
    name: source,
  }));
  const selected = primary.metadata.source
    ? { id: primary.metadata.source, name: primary.metadata.source }
    : null;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)]">
        {t('media.control.source')}
      </span>
      <GlassDropdown
        options={options}
        selected={selected}
        size="compact"
        disabled={disabled}
        ariaLabel={t('media.control.sourceAria', { name: group.name })}
        placeholder={t('media.control.sourcePlaceholder')}
        onChange={(option) => commands.selectEntitySource(targets.source as string, option.id)}
      />
    </div>
  );
}

function TransferControl({
  group,
  targets,
  commands,
  disabled,
}: {
  group: MediaSurfaceGroup;
  targets: ReturnType<typeof resolveTransferTargets>;
  commands: MediaCommands;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const groupingTarget = group.targets.grouping;

  // Grouping is offered only where the player declared the GROUPING feature.
  // Everywhere else the affordance is absent rather than disabled.
  if (!groupingTarget) {
    return null;
  }

  const joinedCount = Math.max(0, group.groupMembers.length - 1);

  return (
    <div className="flex flex-col gap-2 border-t border-[color:var(--ui-separator)] pt-3">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)]">
        {t('media.transfer.title')}
      </span>

      {joinedCount > 0 ? (
        <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">
          {joinedCount === 1
            ? t('media.card.groupedWithOne', { count: joinedCount })
            : t('media.card.groupedWithMany', { count: joinedCount })}
        </span>
      ) : null}

      {targets.length > 0 ? (
        <>
          <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-tertiary)]">
            {t('media.transfer.hint')}
          </p>
          <div className="flex flex-wrap gap-2">
            {targets.map((target) => (
              <button
                key={target.groupId}
                type="button"
                className="glass-button inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-semibold active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
                disabled={disabled}
                aria-label={t('media.transfer.action', { name: target.name })}
                onClick={() => commands.joinEntityToPlayer(groupingTarget, target.entityId)}
              >
                <Send size={14} />
                <span className="max-w-[10rem] truncate">{target.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <MissingValue label={t('media.transfer.none')} />
      )}

      {joinedCount > 0 ? (
        <button
          type="button"
          className="glass-button inline-flex min-h-11 w-fit items-center gap-2 rounded-full px-4 text-xs font-semibold active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
          disabled={disabled}
          onClick={() => commands.unjoinEntity(groupingTarget)}
        >
          <Unlink size={14} />
          {t('media.transfer.leave')}
        </button>
      ) : null}
    </div>
  );
}

function MetadataLine({ group }: { group: MediaSurfaceGroup }) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const details: string[] = [];
  if (metadata.albumName) details.push(`${t('media.card.album')}: ${metadata.albumName}`);
  if (metadata.channel) details.push(`${t('media.card.channel')}: ${metadata.channel}`);
  if (metadata.playlist) details.push(`${t('media.card.playlist')}: ${metadata.playlist}`);
  if (metadata.appName) details.push(`${t('media.card.app')}: ${metadata.appName}`);
  if (!metadata.source && group.targets.source) {
    details.push(t('media.card.sourceMissing'));
  } else if (metadata.source) {
    details.push(`${t('media.control.source')}: ${metadata.source}`);
  }

  if (details.length === 0) {
    return null;
  }

  return (
    <p className="truncate text-xs font-medium text-[color:var(--ui-text-tertiary)]">
      {details.join(' · ')}
    </p>
  );
}

/** The provenance line on a merged card, so the fold is never a surprise. */
function MergeNote({ group }: { group: MediaSurfaceGroup }) {
  const { t } = useI18n();
  if (group.mergeEvidence === 'single') {
    return null;
  }
  const count = Math.max(group.integrations.length, group.entityIds.length);
  return (
    <p className="text-[11px] font-medium text-[color:var(--ui-text-tertiary)]">
      {group.mergeEvidence === 'device'
        ? t('media.card.mergedDevice', { count })
        : t('media.card.mergedConnection', { count })}
      {group.integrations.length > 0 ? ` · ${group.integrations.join(', ')}` : ''}
    </p>
  );
}

function PlayerCard({
  group,
  variant,
  commands,
  transferTargets,
  disabled,
  onOpen,
}: {
  group: MediaSurfaceGroup;
  variant: 'hero' | 'compact';
  commands: MediaCommands;
  transferTargets: ReturnType<typeof resolveTransferTargets>;
  disabled: boolean;
  onOpen?: (entityId: string) => void;
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const isHero = variant === 'hero';
  const openDetail = onOpen ? () => onOpen(group.primary.entityId) : undefined;
  // What is playing matters only while something plays; an idle player
  // saying "no title reported" was only noise.
  const showMissingTitle = group.isActive;

  const identity = (
    <>
      <MediaArtwork group={group} size={variant} />
      {!isHero ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
          <span className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
            {group.name}
          </span>
          <span className="truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {group.primary.displayStateLabel}
          </span>
        </span>
      ) : null}
    </>
  );

  return (
    <article
      className={cn(CARD_CLASS, 'relative', isHero && 'sm:flex-row sm:items-start sm:gap-6')}
      data-testid={`media-card-${group.id}`}
      aria-label={group.name}
    >
      {openDetail ? (
        <button
          type="button"
          onClick={openDetail}
          className={cn(
            'flex min-w-0 gap-4 rounded-xl text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-2 focus-visible:outline-[color:var(--ui-focus-ring)]',
            isHero ? 'sm:flex-col sm:items-center' : 'items-center pr-10',
          )}
          aria-label={t('compact.media.openPlayer', { name: group.name })}
        >
          {identity}
        </button>
      ) : (
        <div className={cn('flex min-w-0 gap-4', isHero ? 'sm:flex-col sm:items-center' : 'items-center')}>
          {identity}
        </div>
      )}
      {openDetail ? (
        <button
          type="button"
          onClick={openDetail}
          className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] transition-colors hover:bg-[color:var(--ui-fill-secondary)] hover:text-[color:var(--ui-text-primary)]"
          aria-label={t('compact.media.playerSettings')}
          title={t('compact.media.playerSettings')}
        >
          <SlidersHorizontal size={16} />
        </button>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {isHero ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)]">
              {group.areaName ?? t('media.area.unassigned')} · {group.primary.displayStateLabel}
            </span>
            <h2 className="truncate text-xl font-semibold text-[color:var(--ui-text-primary)] sm:text-2xl">
              {metadata.title ?? group.name}
            </h2>
            {metadata.title || !showMissingTitle ? null : <MissingValue label={t('media.card.titleMissing')} />}
            {metadata.artist ? (
              <p className="truncate text-sm font-medium text-[color:var(--ui-text-secondary)]">
                {metadata.artist}
              </p>
            ) : (
              <MissingValue label={t('media.card.artistMissing')} />
            )}
            <p className="truncate text-xs font-medium text-[color:var(--ui-text-tertiary)]">
              {group.name}
            </p>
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

        <MetadataLine group={group} />
        {isHero ? <ProgressRow group={group} commands={commands} disabled={disabled} /> : null}
        <TransportControls group={group} commands={commands} disabled={disabled} size={variant} />
        <VolumeControl group={group} commands={commands} disabled={disabled} />
        {isHero ? <SourceControl group={group} commands={commands} disabled={disabled} /> : null}
        <MergeNote group={group} />
        <TransferControl
          group={group}
          targets={transferTargets}
          commands={commands}
          disabled={disabled}
        />
        {openDetail && !group.areaId ? (
          <button
            type="button"
            onClick={openDetail}
            className="inline-flex min-h-9 w-fit items-center gap-1.5 rounded-full border border-[color:var(--ui-border-strong)] px-3.5 text-xs font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-fill-tertiary)]"
          >
            {t('compact.media.chooseRoom')}
          </button>
        ) : null}
      </div>
    </article>
  );
}

export function MediaDashboard({
  haConnected,
  haStates,
  haAreas = [],
  haEntityRegistry = [],
  haDeviceRegistry = [],
  runHaCoordinatedCommand,
  onOpenPlayer,
}: MediaDashboardProps) {
  const { t, locale } = useI18n();
  // The header scrolls away with the page instead of pinning and shrinking.
  const isHeaderCompact = false;
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  const noopCommand = React.useCallback(async () => false, []);
  const commands = useMediaEntityCommands({
    isHaConnected: haConnected && Boolean(runHaCoordinatedCommand),
    haStatesForUi: haStates,
    runHaCoordinatedCommand: runHaCoordinatedCommand ?? noopCommand,
  });

  // Positions only advance while something is actually playing, so the clock
  // runs only then and stops the page repainting an idle house every second.
  const hasPlayback = React.useMemo(
    () =>
      Object.entries(haStates).some(
        ([entityId, entity]) =>
          entityId.startsWith('media_player.') &&
          normalizeMediaPlayerStateKey(entity?.state ?? entity?.stateLabel) === 'playing',
      ),
    [haStates],
  );

  React.useEffect(() => {
    if (!hasPlayback) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasPlayback]);

  const model = React.useMemo(
    () =>
      buildMediaSurfaceModel({
        states: haStates,
        entityRegistry: haEntityRegistry,
        deviceRegistry: haDeviceRegistry,
        areas: haAreas,
        nowMs,
        locale,
      }),
    [haAreas, haDeviceRegistry, haEntityRegistry, haStates, locale, nowMs],
  );

  const controlsDisabled = !haConnected || !runHaCoordinatedCommand;

  if (!model.hasAnyPlayer) {
    return (
      <div className="media-dashboard dashboard-page-scroll">
        <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] items-center justify-center px-4">
          <section className="media-surface flex w-full max-w-xl flex-col items-center px-6 py-10 text-center sm:px-10 sm:py-12">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
              <Music2 size={24} />
            </span>
            <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[color:var(--ui-text-primary)]">
              {t('media.empty.title')}
            </h1>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {t('media.empty.description')}
            </p>
          </section>
        </div>
      </div>
    );
  }

  const playerLabel =
    model.playerCount === 1
      ? t('media.summary.playersOne', { count: model.playerCount })
      : t('media.summary.playersMany', { count: model.playerCount });
  const activeLabel =
    model.activeCount === 0
      ? t('media.summary.activeNone')
      : model.activeCount === 1
        ? t('media.summary.activeOne', { count: model.activeCount })
        : t('media.summary.activeMany', { count: model.activeCount });

  const [headline, ...otherActive] = model.activeGroups;

  return (
    <div className="media-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide min-w-0 max-w-full">
        <header
          data-testid="media-page-header"
          data-compact={isHeaderCompact ? 'true' : 'false'}
          className={cn('media-page-header w-full', isHeaderCompact && 'media-page-header-compact')}
        >
          <div className="media-page-header-surface flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="media-page-title dashboard-page-title truncate pl-1 sm:pl-0">
                {t('media.page.title')}
              </h1>
              <p className="mt-0.5 pl-1 text-xs font-medium text-[color:var(--ui-text-secondary)] sm:pl-0">
                {playerLabel} · {activeLabel}
              </p>
            </div>
            {/* Activity, one tap away on phones. */}
            <PageActivityButton />
          </div>
        </header>

        {!haConnected ? (
          <section className="media-surface mt-5 flex flex-col gap-1 p-4">
            <h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
              {t('media.offline.title')}
            </h2>
            <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
              {t('media.offline.description')}
            </p>
          </section>
        ) : null}

        <RadioSection />

        <section className="mt-6 flex flex-col gap-3" aria-label={t('media.section.nowPlaying')}>
          <h2 className="pl-1 text-sm font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)] sm:pl-0">
            {t('media.section.nowPlaying')}
          </h2>

          {headline ? (
            <>
              <PlayerCard
                group={headline}
                variant="hero"
                commands={commands}
                transferTargets={resolveTransferTargets(model, headline.id)}
                disabled={controlsDisabled}
                onOpen={onOpenPlayer}
              />
              {otherActive.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {otherActive.map((group) => (
                    <PlayerCard
                      key={group.id}
                      group={group}
                      variant="compact"
                      commands={commands}
                      transferTargets={resolveTransferTargets(model, group.id)}
                      disabled={controlsDisabled}
                      onOpen={onOpenPlayer}
                    />
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="media-surface flex flex-col gap-1 p-5">
              <h3 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
                {t('media.nowPlaying.emptyTitle')}
              </h3>
              <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
                {t('media.nowPlaying.emptyDescription')}
              </p>
            </div>
          )}
        </section>

        <section className="mt-8 flex flex-col gap-5 pb-6" aria-label={t('media.section.rooms')}>
          <h2 className="pl-1 text-sm font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)] sm:pl-0">
            {t('media.section.rooms')}
          </h2>

          {model.areaSections.map((section) => {
            const count = section.groups.reduce((total, group) => total + group.entityIds.length, 0);
            return (
              <div key={section.areaId ?? 'unassigned'} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pl-1 sm:pl-0">
                  <h3 className="text-base font-semibold text-[color:var(--ui-text-primary)]">
                    {section.areaName ?? t('media.area.unassigned')}
                  </h3>
                  <span className="text-xs font-medium text-[color:var(--ui-text-tertiary)]">
                    {count === 1
                      ? t('media.area.playersOne', { count })
                      : t('media.area.playersMany', { count })}
                  </span>
                  {section.areaId === null ? (
                    <span className="text-xs font-medium text-[color:var(--ui-text-tertiary)]">
                      {t('media.area.unassignedHint')}
                    </span>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {section.groups.map((group) => (
                    <PlayerCard
                      key={group.id}
                      group={group}
                      variant="compact"
                      commands={commands}
                      transferTargets={resolveTransferTargets(model, group.id)}
                      disabled={controlsDisabled}
                      onOpen={onOpenPlayer}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        {model.offlineGroups.length > 0 ? (
          <section className="flex flex-col gap-3 pb-6" aria-label={t('media.section.unreachable')}>
            <h2 className="pl-1 text-sm font-semibold uppercase tracking-wide text-[color:var(--ui-text-tertiary)] sm:pl-0">
              {t('media.section.unreachable')}
            </h2>
            <div className="media-surface flex flex-col gap-3 p-4">
              <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
                {t('media.unreachable.description')}
              </p>
              <ul className="flex flex-wrap gap-2">
                {model.offlineGroups.map((group) => (
                  <li key={group.id} className="min-w-0 max-w-full">
                    <button
                      type="button"
                      disabled={!onOpenPlayer}
                      onClick={() => onOpenPlayer?.(group.primary.entityId)}
                      className="inline-flex min-h-8 min-w-0 max-w-full items-baseline gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 py-1 text-xs transition-colors hover:border-[color:var(--ui-border-strong)] disabled:cursor-default"
                    >
                      <span className="truncate font-medium text-[color:var(--ui-text-primary)]">{group.name}</span>
                      {group.areaName ? (
                        <span className="shrink-0 text-[color:var(--ui-text-tertiary)]">{group.areaName}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default MediaDashboard;
