import type { RadioContextValue } from './RadioPlayerContext';
import type { RadioStation, RadioTarget } from './radioModel';

const DEVICE_TARGET: RadioTarget = { kind: 'device' };

export function sameRadioTarget(first: RadioTarget | null, second: RadioTarget) {
  if (!first) return false;
  if (first.kind === 'device' || second.kind === 'device') return first.kind === second.kind;
  return first.entityId === second.entityId;
}

/** Where a tap plays: the chosen target, or this device when the chosen player is gone. */
export function effectiveRadioTarget(radio: Pick<RadioContextValue, 'selectedTarget' | 'players'>): RadioTarget {
  const selected = radio.selectedTarget;
  return selected.kind === 'player' && !radio.players.some((player) => player.entityId === selected.entityId)
    ? DEVICE_TARGET
    : selected;
}

/** This device cannot play here (an older panel file, or outside Home Assistant) and no player is chosen. */
export function radioNeedsPlayer(radio: Pick<RadioContextValue, 'canPlayOnDevice'>, target: RadioTarget) {
  return target.kind === 'device' && !radio.canPlayOnDevice;
}

/**
 * A tap on a station. The one playing stops; after a failure the same tap
 * tries it again, and a paused one resumes. Anything else starts on the
 * target, unless there is nowhere to play it ('needs-player').
 */
export function tapRadioStation(radio: RadioContextValue, station: RadioStation, target: RadioTarget): 'handled' | 'needs-player' {
  if (radio.station?.uri === station.uri && sameRadioTarget(radio.activeTarget, target)) {
    if (radio.status === 'error') radio.retry();
    else if (radio.status === 'paused') radio.resume();
    else radio.stop();
    return 'handled';
  }
  if (radioNeedsPlayer(radio, target)) return 'needs-player';
  if (target !== radio.selectedTarget) radio.selectTarget(target);
  radio.play(station, target);
  return 'handled';
}
