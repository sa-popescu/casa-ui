import type { TvChannel } from './tvModel';
import type { TvDeviceSupport } from './tvDeviceSupport';

/**
 * Which channels this device can play. With Widevine: every one. Without it
 * (every browser on iPhone and iPad, Safari, a browser with DRM turned off):
 * only the channels with an official clear stream, provided the browser has an
 * HLS player of its own or Media Source Extensions for Shaka. The others stay
 * in the list, dimmed, with a plain explanation.
 */

export type TvAvailability = {
  // Some channels cannot play here.
  limited: boolean;
  // Null while the browser is still being asked, or when every channel plays.
  playable: ReadonlySet<string> | null;
  // The names of the channels that play here when limited, in list order.
  playableNames: string[];
  // Which explanation fits: iPhone and iPad, or any other browser.
  device: 'apple-mobile' | 'browser';
};

const EVERYTHING: TvAvailability = { limited: false, playable: null, playableNames: [], device: 'browser' };

export function tvAvailability(channels: readonly TvChannel[], support: TvDeviceSupport | null): TvAvailability {
  // Unknown yet, or Widevine: nothing changes.
  if (!support || support.widevine) return EVERYTHING;
  const canPlayClear = support.nativeHls || support.mediaSource;
  const playableChannels = canPlayClear ? channels.filter((channel) => channel.clear === true) : [];
  return {
    limited: true,
    playable: new Set(playableChannels.map((channel) => channel.slug)),
    playableNames: playableChannels.map((channel) => channel.name),
    device: support.appleMobile ? 'apple-mobile' : 'browser',
  };
}

export function canPlayTvChannelHere(availability: TvAvailability, slug: string) {
  return !availability.playable || availability.playable.has(slug);
}

// The channels to list: all of them, or only those that play here when the
// filter is on.
export function tvChannelsToShow(channels: TvChannel[], availability: TvAvailability, onlyPlayable: boolean) {
  if (!availability.limited || !onlyPlayable) return channels;
  return channels.filter((channel) => canPlayTvChannelHere(availability, channel.slug));
}

/**
 * The filter "only what plays on this device": offered only when some
 * channels cannot play here but some can, and on unless the viewer turned it
 * off on this device (null: never chosen).
 */
export function tvPlayableFilter(availability: TvAvailability, stored: boolean | null) {
  const offered = availability.limited && availability.playableNames.length > 0;
  return { offered, on: offered && (stored ?? true) };
}
