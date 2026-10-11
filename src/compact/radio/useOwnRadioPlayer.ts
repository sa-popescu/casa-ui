import { useEffect } from 'react';
import { useThisDevicePlayer } from '../devices/useThisDevicePlayer';
import type { RadioContextValue } from './RadioPlayerContext';

const NO_PLAYERS: readonly { entityId: string }[] = [];
const ignore = () => undefined;

/**
 * This device's Music Assistant player, when it is one: the place the radio
 * plays "on this device". What it plays there is an entity of Home
 * Assistant's, so every other device sees it, turns it down and stops it.
 * The page's own sound stays the way only for a device that is no player (a
 * phone that never became one, say), which nobody else can reach anyway.
 *
 * A choice of "this device" remembered from before the device became a player
 * follows it there, unless a station plays through the page right now.
 */
export function useOwnRadioPlayer(radio: RadioContextValue | null): string | null {
  const own = useThisDevicePlayer(radio?.players ?? NO_PLAYERS, ignore).player;
  const selectedKind = radio?.selectedTarget.kind;
  const playsInPage = radio?.activeTarget?.kind === 'device' && radio.status !== 'idle' && radio.status !== 'error';
  const selectTarget = radio?.selectTarget;

  useEffect(() => {
    if (own && selectedKind === 'device' && !playsInPage) selectTarget?.({ kind: 'player', entityId: own });
  }, [own, playsInPage, selectTarget, selectedKind]);

  return own;
}
