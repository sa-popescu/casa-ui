// What the radio player remembers on this device: where it plays, how loud,
// and the keys it is kept under.
import { getSafeStorage, safeGetItem } from '../../../services/safeStorage';
import { parseStoredVolume, type RadioTarget } from '../radioModel';

const TARGET_STORAGE_KEY = 'casaui.radio.target.v1';
export const VOLUME_STORAGE_KEY = 'casaui.radio.volume.v1';
export const RECENT_STORAGE_KEY = 'casaui.radio.recent.v1';

export function readStoredTarget(): RadioTarget {
  try {
    const raw = window.localStorage.getItem(TARGET_STORAGE_KEY);
    if (raw && raw.startsWith('media_player.')) return { kind: 'player', entityId: raw };
  } catch {
    // Storage blocked: this device plays by default.
  }
  return { kind: 'device' };
}

export function storeTarget(target: RadioTarget) {
  try {
    window.localStorage.setItem(TARGET_STORAGE_KEY, target.kind === 'player' ? target.entityId : 'device');
  } catch {
    // Remembering the choice is a convenience only.
  }
}

export function readStoredVolume() {
  return parseStoredVolume(safeGetItem(getSafeStorage(), VOLUME_STORAGE_KEY)) ?? 1;
}
