/**
 * The Media surface.
 *
 * A player first: the cover in large, what plays, and its controls. Beside
 * it (under it on a phone) every player of the house, so what sounds on
 * another device is seen and turned down from here. A tap there only shows
 * that player in large; the music moves when it is asked to by name.
 *
 * Nothing on this page is invented. Artwork, titles, artists, positions and
 * volumes are drawn only when Home Assistant reported them, and every gap says
 * which reading is missing rather than filling in a placeholder. Commands go
 * through the coordinated transport, so they are no-ops while Home Assistant
 * is unreachable instead of pretending to have worked.
 *
 * Speaker groups (moving the music to another room) live in the player's
 * detail sheet, which every card opens.
 *
 * This module only puts the page together. Its state lives in the hooks of
 * `media/page/`, the model of the house's players in `media/surface/`, and
 * the cards and the list of players in the other folders of `media/`.
 */
import React from 'react';
import { useMediaEntityCommands, type HaCoordinatedCommandArgs } from '../components/dashboard/mainboard/useMediaCommands';
import { MediaTabs } from '../compact/media/MediaTabs';
import { RADIO_ROUTE } from '../compact/media/mediaTabRoute';
import { MusicActionsProvider } from '../compact/music/MusicActions';
import { MusicQueueSheet } from '../compact/music/MusicQueueSheet';
import { RadioShelf } from '../compact/radio/RadioShelf';
import type { HaArea } from '../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../types/ha';
import { cn } from '../utils/cn';
import { NowPlayingSection } from './media/nowPlaying/NowPlayingSection';
import { ShownPlayerCard } from './media/nowPlaying/ShownPlayerCard';
import { MediaEmptyPage } from './media/page/MediaEmptyPage';
import { MediaOfflineNotice } from './media/page/MediaOfflineNotice';
import { MediaPageHeader } from './media/page/MediaPageHeader';
import { useMediaMusicActions } from './media/page/useMediaMusicActions';
import { useMediaPlayerSelection } from './media/page/useMediaPlayerSelection';
import { useMediaSurfaceModel } from './media/page/useMediaSurfaceModel';
import { hasMediaPlayersList, MediaPlayersList } from './media/playersList/MediaPlayersList';

type MediaDashboardProps = {
  haConnected: boolean;
  haStates: HaEntityStateMap;
  haAreas?: HaArea[];
  haEntityRegistry?: HaEntityRegistryEntry[];
  haDeviceRegistry?: HaDeviceRegistryEntry[];
  /** The coordinated command transport owned by the dashboard shell. */
  runHaCoordinatedCommand?: (args: HaCoordinatedCommandArgs) => Promise<boolean>;
  /** Opens a player's detail sheet: its room and speaker groups are changed there. */
  onOpenPlayer?: (entityId: string) => void;
  /** Goes to another page of the dashboard: the library tab, the Radio page. */
  onNavigate?: (route: string) => void;
};

export function MediaDashboard({
  haConnected,
  haStates,
  haAreas = [],
  haEntityRegistry = [],
  haDeviceRegistry = [],
  runHaCoordinatedCommand,
  onOpenPlayer,
  onNavigate,
}: MediaDashboardProps) {
  const noopCommand = React.useCallback(async () => false, []);
  const commands = useMediaEntityCommands({
    isHaConnected: haConnected && Boolean(runHaCoordinatedCommand),
    haStatesForUi: haStates,
    runHaCoordinatedCommand: runHaCoordinatedCommand ?? noopCommand,
  });
  const model = useMediaSurfaceModel({
    states: haStates,
    entityRegistry: haEntityRegistry,
    deviceRegistry: haDeviceRegistry,
    areas: haAreas,
  });
  const controlsDisabled = !haConnected || !runHaCoordinatedCommand;
  const selection = useMediaPlayerSelection(model);
  const music = useMediaMusicActions(runHaCoordinatedCommand);

  if (!model.hasAnyPlayer) {
    return <MediaEmptyPage onNavigate={onNavigate} />;
  }

  const { selected, selectedMusic, thisDeviceGroup, localRadio, showsRadio, moveSource, moveSourceMusic } = selection;
  const { musicApi } = music;
  const hasList = hasMediaPlayersList(model.players.length, localRadio !== null, selection.offerSetup);

  return (
    <div className="media-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide min-w-0 max-w-full">
        <MediaPageHeader />

        <div className="mt-4">
          <MediaTabs current="now" onNavigate={onNavigate} />
        </div>

        {!haConnected ? <MediaOfflineNotice /> : null}

        <div
          className={cn(
            'mt-6 grid min-w-0 gap-6',
            hasList ? 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start' : 'mx-auto w-full max-w-3xl',
          )}
        >
          <NowPlayingSection
            localRadio={showsRadio ? localRadio : null}
            onOpenRadio={onNavigate ? () => onNavigate(RADIO_ROUTE) : undefined}
          >
            {selected ? (
              <ShownPlayerCard
                group={selected}
                thisDeviceGroup={thisDeviceGroup}
                commands={commands}
                disabled={controlsDisabled}
                onOpen={onOpenPlayer}
                onNavigate={onNavigate}
                moveSource={moveSource}
                onMoveHere={
                  moveSource && moveSourceMusic && selectedMusic
                    ? () => music.transferQueue(moveSourceMusic, selectedMusic)
                    : undefined
                }
                onPlayRecent={selectedMusic && musicApi ? () => music.playRecent(selectedMusic) : undefined}
                onOpenQueue={selectedMusic && musicApi ? () => music.openQueue(selectedMusic) : undefined}
              />
            ) : null}
          </NowPlayingSection>

          <MediaPlayersList
            players={model.players}
            offline={model.offlineGroups}
            selected={showsRadio ? undefined : selected}
            thisDeviceGroup={thisDeviceGroup}
            localRadio={
              localRadio?.station
                ? {
                    stationName: localRadio.station.name,
                    logo: localRadio.station.logo,
                    current: showsRadio,
                    onSelect: selection.showRadio,
                  }
                : undefined
            }
            setup={selection.offerSetup ? { settingUp: selection.thisDevice.settingUp, onChoose: selection.thisDevice.choose } : undefined}
            commands={commands}
            disabled={controlsDisabled}
            onSelect={selection.choosePlayer}
          />
        </div>

        {/* The radio comes after the player, never above it; every station,
            the player choice and the sleep timer are on the Radio page. */}
        <RadioShelf onOpenPage={() => onNavigate?.(RADIO_ROUTE)} />

        {music.queueOpen && musicApi ? (
          <MusicActionsProvider api={musicApi} players={selection.musicPlayers}>
            <MusicQueueSheet api={musicApi} open onClose={music.closeQueue} />
          </MusicActionsProvider>
        ) : null}
      </div>
    </div>
  );
}

export default MediaDashboard;
