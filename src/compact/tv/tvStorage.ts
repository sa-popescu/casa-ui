import { getSafeStorage, safeGetItem, safeSetItem } from '../../services/safeStorage';
import { isTvSlug, normalizeTvFavourites } from './tvModel';

/**
 * What the TV page keeps on this device only: the last channel watched here,
 * the favourites of someone who cannot write the household's shared list
 * (only a Home Assistant administrator can), and whether a device without
 * Widevine lists only what it can play. The token is never stored here.
 */

const LAST_CHANNEL_KEY = 'casaui.tv.lastChannel.v1';
const DEVICE_FAVOURITES_KEY = 'casaui.tv.favourites.v1';
// "Only what plays on this device", on a device without Widevine.
const ONLY_PLAYABLE_KEY = 'casaui.tv.onlyPlayable.v1';

// Null until the viewer turns the filter on or off on this device.
export function readTvOnlyPlayable(): boolean | null {
  const value = safeGetItem(getSafeStorage('local'), ONLY_PLAYABLE_KEY);
  return value === 'true' ? true : value === 'false' ? false : null;
}

export function writeTvOnlyPlayable(on: boolean) {
  safeSetItem(getSafeStorage('local'), ONLY_PLAYABLE_KEY, on ? 'true' : 'false');
}

export function readLastTvChannel(): string | null {
  const value = safeGetItem(getSafeStorage('local'), LAST_CHANNEL_KEY);
  return isTvSlug(value) ? value : null;
}

export function writeLastTvChannel(slug: string) {
  if (isTvSlug(slug)) safeSetItem(getSafeStorage('local'), LAST_CHANNEL_KEY, slug);
}

// Null when this device has no list of its own and follows the shared one.
export function readDeviceTvFavourites(): string[] | null {
  const raw = safeGetItem(getSafeStorage('local'), DEVICE_FAVOURITES_KEY);
  if (raw === null) return null;
  try {
    return normalizeTvFavourites(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeDeviceTvFavourites(favourites: readonly string[]) {
  return safeSetItem(getSafeStorage('local'), DEVICE_FAVOURITES_KEY, JSON.stringify(normalizeTvFavourites(favourites)));
}
