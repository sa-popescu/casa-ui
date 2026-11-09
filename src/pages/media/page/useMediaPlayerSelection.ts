/**
 * Which player the Media page shows in large, and how that changes: a tap on
 * a row, this device becoming a player, the radio this device plays itself.
 * Looking at a player never moves its music.
 */
import React from 'react';
import { useThisDevicePlayer } from '../../../compact/devices/useThisDevicePlayer';
import { readStoredMusicPlayer, storeMusicPlayer } from '../../../compact/music/musicModel';
import { useRadioPlayer } from '../../../compact/radio/RadioPlayerContext';
import type { RadioPlayer } from '../../../compact/radio/radioModel';
import { musicEntityOf } from '../music/musicEntity';
import { isLocalRadioActive } from '../nowPlaying/LocalRadioCard';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import type { MediaSurfaceModel } from '../surface/mediaSurfaceModel';
import { groupOf, resolveMoveSource, selectShownPlayer } from './mediaPageModel';

const NO_PLAYERS: RadioPlayer[] = [];

export function useMediaPlayerSelection(model: MediaSurfaceModel) {
  const radio = useRadioPlayer();
  const musicPlayers = radio?.players ?? NO_PLAYERS;
  // The player the page shows, remembered with the library's "Redă pe".
  const [choice, setChoice] = React.useState<string | null>(() => readStoredMusicPlayer());
  // The player tapped on this visit. It is shown whatever plays elsewhere:
  // the remembered choice alone gives way to a player that plays or is
  // paused, so a tap on a resting player used to do nothing next to one.
  const [picked, setPicked] = React.useState<string | null>(null);
  // The radio this device plays itself leads the page until another player is
  // tapped; a tap on its row brings it back.
  const [radioHidden, setRadioHidden] = React.useState(false);
  const remember = React.useCallback((entityId: string) => {
    setChoice(entityId);
    storeMusicPlayer(entityId);
  }, []);

  // This device just became a player: the page shows it. What plays
  // elsewhere stays there until it is moved here by name.
  const thisDevice = useThisDevicePlayer(musicPlayers, (entityId) => {
    setPicked(entityId);
    setRadioHidden(true);
    remember(entityId);
  });

  const localRadio = isLocalRadioActive(radio) ? radio : null;
  // A station that ended takes its claim on the page with it.
  if (!localRadio && radioHidden) setRadioHidden(false);
  const showsRadio = localRadio !== null && !radioHidden;

  const thisDeviceGroup = groupOf(model.players, thisDevice.player);
  const selected = selectShownPlayer(model.players, { picked, choice, thisDevicePlayer: thisDevice.player });
  const selectedMusic = musicEntityOf(selected, musicPlayers);
  const moveSource = resolveMoveSource({ selected, activeGroups: model.activeGroups, musicPlayers, showsRadio });
  const moveSourceMusic = musicEntityOf(moveSource, musicPlayers);

  // Another player: the page shows it. Looking at a player never moves the
  // music; turning the kitchen down must not bring its queue here.
  const choosePlayer = (group: MediaSurfaceGroup) => {
    setRadioHidden(true);
    const next = musicEntityOf(group, musicPlayers) ?? group.primary.entityId;
    setPicked(next);
    remember(next);
  };

  return {
    musicPlayers,
    thisDevice,
    thisDeviceGroup,
    /** The radio this device plays itself, whether or not it leads the page. */
    localRadio,
    showsRadio,
    showRadio: () => setRadioHidden(false),
    selected,
    selectedMusic,
    moveSource,
    moveSourceMusic,
    choosePlayer,
    offerSetup: musicPlayers.length > 0 && thisDevice.offered && !thisDeviceGroup,
  };
}
