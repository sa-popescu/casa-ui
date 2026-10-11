/**
 * Every player of the house, under the one the page shows in large.
 *
 * The question it answers is "what sounds elsewhere, and can I turn it down
 * from here": a player that plays keeps its pause and its volume on its row,
 * so the kitchen tablet is quietened without leaving what this device plays.
 * A tap on a row only shows that player above; it never moves the music.
 */
import React from 'react';
import { MonitorSpeaker, Pause, Play, Radio, Speaker, Tv, type LucideIcon } from 'lucide-react';
import { SectionHeader } from '../../components/compact';
import type { useMediaEntityCommands } from '../../components/dashboard/mainboard/useMediaCommands';
import { isMusicAssistantCover, useMusicCover } from '../../compact/music/useMusicCover';
import { RadioVolumeSlider } from '../../compact/radio/RadioVolumeSlider';
import { useI18n } from '../../i18n/I18nProvider';
import { cn } from '../../utils/cn';
import type { MediaSurfaceGroup } from './mediaSurfaceModel';

type MediaCommands = ReturnType<typeof useMediaEntityCommands>;

/** The station this device plays through its own speaker, which is no entity of Home Assistant's. */
export type LocalRadioRow = {
  stationName: string;
  logo: string | null;
  current: boolean;
  onSelect: () => void;
};

/** This device, offered as a player before it is one. */
export type ThisDeviceSetup = {
  settingUp: boolean;
  onChoose: () => void;
};

type MediaPlayersListProps = {
  // The players that answer, best first (mediaSurfaceModel's `players`).
  players: MediaSurfaceGroup[];
  offline: MediaSurfaceGroup[];
  // The player shown in large, or undefined while the local radio is.
  selected: MediaSurfaceGroup | undefined;
  thisDeviceGroup: MediaSurfaceGroup | undefined;
  localRadio?: LocalRadioRow;
  setup?: ThisDeviceSetup;
  commands: MediaCommands;
  disabled: boolean;
  onSelect: (group: MediaSurfaceGroup) => void;
};

const ROW_CLASS = 'media-surface flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 p-2 pr-3';
const ROW_BUTTON_CLASS =
  'flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[var(--ui-radius-tile)] text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ui-focus-ring)]';
const SMALL_CONTROL_CLASS =
  'ui-control inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-35';

function iconOf(deviceClass: string | undefined, mine: boolean): LucideIcon {
  if (mine) return MonitorSpeaker;
  if (deviceClass === 'tv') return Tv;
  return Speaker;
}

function RowCover({ url, icon: Icon }: { url: string | null | undefined; icon: LucideIcon }) {
  // A cover that does not load gives way to the icon, not to a broken image.
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  return (
    <span className="media-artwork flex h-12 w-12 shrink-0 items-center justify-center text-[color:var(--ui-text-tertiary)]" aria-hidden="true">
      {url && failedUrl !== url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailedUrl(url)} />
      ) : (
        <Icon size={20} strokeWidth={1.6} />
      )}
    </span>
  );
}

function RowText({ name, detail, current }: { name: string; detail: string; current: boolean }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{name}</span>
      <span className="truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">
        {current ? `${t('media.players.current')} · ${detail}` : detail}
      </span>
    </span>
  );
}

function PlayerRow({
  group,
  mine,
  current,
  commands,
  disabled,
  onSelect,
}: {
  group: MediaSurfaceGroup;
  mine: boolean;
  current: boolean;
  commands: MediaCommands;
  disabled: boolean;
  onSelect: (group: MediaSurfaceGroup) => void;
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  const { targets } = group;
  const relayedPlayer = isMusicAssistantCover(metadata.imageUrl) ? group.primary.entityId : null;
  const relayedCover = useMusicCover(relayedPlayer, metadata.title);
  const cover = relayedPlayer ? relayedCover : metadata.imageUrl;

  const label = mine ? t('devices.thisDevice') : group.name;
  const name = group.areaName ? `${label} · ${group.areaName}` : label;
  const playing = group.primary.state === 'playing' || group.primary.state === 'buffering';
  const what = metadata.title ? (metadata.artist ? `${metadata.title} · ${metadata.artist}` : metadata.title) : null;
  const detail = what && group.isActive ? what : group.primary.displayStateLabel;
  // The player shown in large has these controls there already.
  const withControls = group.isActive && !current;
  const volume = metadata.volumeLevel;

  return (
    <li className={cn(ROW_CLASS, current && 'border-[color:var(--ui-text-primary)]')} data-testid={`media-player-row-${group.id}`}>
      <button type="button" className={ROW_BUTTON_CLASS} aria-pressed={current} onClick={() => onSelect(group)}>
        <RowCover url={group.isActive ? cover : null} icon={iconOf(metadata.deviceClass, mine)} />
        <RowText name={name} detail={detail} current={current} />
      </button>
      {withControls ? (
        // On a phone the controls take the row under the name.
        <span className="flex w-full items-center justify-end gap-2 sm:w-auto">
          {targets.volume && volume !== undefined ? (
            <RadioVolumeSlider
              className="h-11 min-w-0 flex-1 cursor-pointer accent-[color:var(--ui-accent)] sm:w-28 sm:flex-none"
              value={volume / 100}
              live={false}
              label={t('media.control.volumeAria', { name })}
              onChange={(value, options) => {
                if (options?.final && !disabled) commands.setEntityVolume(targets.volume as string, Math.round(value * 100));
              }}
            />
          ) : null}
          {targets.playback ? (
            <button
              type="button"
              className={SMALL_CONTROL_CLASS}
              disabled={disabled}
              aria-label={playing ? t('media.players.pause', { name }) : t('media.players.play', { name })}
              title={playing ? t('media.control.pause') : t('media.control.play')}
              onClick={() => commands.toggleEntityPlayback(targets.playback as string)}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}

function Rows({ title, children }: { title: string; children: React.ReactNode }) {
  const headingId = React.useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">
        {title}
      </h3>
      <ul className="flex flex-col gap-2" aria-labelledby={headingId}>
        {children}
      </ul>
    </div>
  );
}

/** Whether there is anything to list: more than the one player the page already shows, or this device to add. */
export function hasMediaPlayersList(playerCount: number, hasLocalRadio: boolean, hasSetup: boolean) {
  return playerCount + (hasLocalRadio ? 1 : 0) > 1 || hasSetup;
}

export function MediaPlayersList({
  players,
  offline,
  selected,
  thisDeviceGroup,
  localRadio,
  setup,
  commands,
  disabled,
  onSelect,
}: MediaPlayersListProps) {
  const { t } = useI18n();
  // This device first within each part, then the order the model gave.
  const ordered = thisDeviceGroup ? [thisDeviceGroup, ...players.filter((group) => group !== thisDeviceGroup)] : players;
  const playing = ordered.filter((group) => group.isActive);
  const resting = ordered.filter((group) => !group.isActive);

  // With one player and nothing else to choose there is no list to draw.
  if (!hasMediaPlayersList(players.length, Boolean(localRadio), Boolean(setup))) return null;

  const row = (group: MediaSurfaceGroup) => (
    <PlayerRow
      key={group.id}
      group={group}
      mine={group === thisDeviceGroup}
      current={group === selected}
      commands={commands}
      disabled={disabled}
      onSelect={onSelect}
    />
  );

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="media-players-title">
      <SectionHeader id="media-players-title" title={t('media.section.players')} />

      {playing.length > 0 || localRadio ? (
        <Rows title={t('media.players.playing')}>
          {localRadio ? (
            <li className={cn(ROW_CLASS, localRadio.current && 'border-[color:var(--ui-text-primary)]')} data-testid="media-player-row-local-radio">
              <button type="button" className={ROW_BUTTON_CLASS} aria-pressed={localRadio.current} onClick={localRadio.onSelect}>
                <RowCover url={localRadio.logo} icon={Radio} />
                <RowText name={t('devices.thisDevice')} detail={localRadio.stationName} current={localRadio.current} />
              </button>
            </li>
          ) : null}
          {playing.map(row)}
        </Rows>
      ) : null}

      {resting.length > 0 ? <Rows title={t('media.section.rooms')}>{resting.map(row)}</Rows> : null}

      {setup ? (
        <button
          type="button"
          className="cx-radio-chip self-start"
          aria-busy={setup.settingUp || undefined}
          disabled={disabled || setup.settingUp}
          onClick={setup.onChoose}
        >
          <MonitorSpeaker size={15} aria-hidden="true" />
          {setup.settingUp ? t('devices.thisDevice.settingUp') : t('media.players.addThisDevice')}
        </button>
      ) : null}

      {offline.length > 0 ? (
        // Players that do not answer are named once, without a row of dead controls.
        <p className="px-1 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
          {`${t('media.section.unreachable')}: ${offline.map((group) => group.name).join(', ')}`}
        </p>
      ) : null}
    </section>
  );
}
