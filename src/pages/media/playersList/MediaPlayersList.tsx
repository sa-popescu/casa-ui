/**
 * Every player of the house, under the one the page shows in large.
 *
 * The question it answers is "what sounds elsewhere, and can I turn it down
 * from here": a player that plays keeps its pause and its volume on its row,
 * so the kitchen tablet is quietened without leaving what this device plays.
 * A tap on a row only shows that player above; it never moves the music.
 */
import { MonitorSpeaker, Radio } from 'lucide-react';
import { SectionHeader } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaCommands } from '../mediaCommands';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { PlayerRow } from './PlayerRow';
import { ROW_BUTTON_CLASS, ROW_CLASS } from './playerRowClasses';
import { RowCover } from './RowCover';
import { Rows } from './Rows';
import { RowText } from './RowText';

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
