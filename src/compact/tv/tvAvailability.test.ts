import { describe, expect, it } from 'vitest';
import { canPlayTvChannelHere, tvAvailability, tvChannelsToShow, tvPlayableFilter } from './tvAvailability';
import type { TvDeviceSupport } from './tvDeviceSupport';
import type { TvChannel } from './tvModel';

const CHANNELS: TvChannel[] = [
  { slug: 'digi24', name: 'Digi 24', logo: null, clear: true },
  { slug: 'digisport1', name: 'Digi Sport 1', logo: null },
  { slug: 'tvr1', name: 'TVR 1', logo: null, clear: true },
  { slug: 'hbo', name: 'HBO', logo: null },
];

const DESKTOP_CHROME: TvDeviceSupport = { widevine: true, nativeHls: false, mediaSource: true, appleMobile: false };
const IPHONE: TvDeviceSupport = { widevine: false, nativeHls: true, mediaSource: true, appleMobile: true };
const FIREFOX_WITHOUT_DRM: TvDeviceSupport = { widevine: false, nativeHls: false, mediaSource: true, appleMobile: false };
const NOTHING: TvDeviceSupport = { widevine: false, nativeHls: false, mediaSource: false, appleMobile: false };

describe('what plays on this device', () => {
  it('is every channel with Widevine, and while the browser is still being asked', () => {
    for (const support of [DESKTOP_CHROME, null]) {
      const availability = tvAvailability(CHANNELS, support);
      expect(availability.limited).toBe(false);
      expect(CHANNELS.every((channel) => canPlayTvChannelHere(availability, channel.slug))).toBe(true);
      expect(tvChannelsToShow(CHANNELS, availability, true)).toBe(CHANNELS);
    }
  });

  it('is only the clear channels on an iPhone, named in list order', () => {
    const availability = tvAvailability(CHANNELS, IPHONE);
    expect(availability).toMatchObject({ limited: true, playableNames: ['Digi 24', 'TVR 1'], device: 'apple-mobile' });
    expect(canPlayTvChannelHere(availability, 'digi24')).toBe(true);
    expect(canPlayTvChannelHere(availability, 'digisport1')).toBe(false);
    expect(tvChannelsToShow(CHANNELS, availability, true).map((channel) => channel.slug)).toEqual(['digi24', 'tvr1']);
    // The filter off: everything listed, the others dimmed by the grid.
    expect(tvChannelsToShow(CHANNELS, availability, false)).toBe(CHANNELS);
  });

  it('is the clear channels through Shaka in a browser without Widevine or HLS of its own', () => {
    const availability = tvAvailability(CHANNELS, FIREFOX_WITHOUT_DRM);
    expect(availability).toMatchObject({ limited: true, playableNames: ['Digi 24', 'TVR 1'], device: 'browser' });
  });

  it('is nothing where neither HLS nor Media Source Extensions exist', () => {
    const availability = tvAvailability(CHANNELS, NOTHING);
    expect(availability.limited).toBe(true);
    expect(availability.playableNames).toEqual([]);
    expect(CHANNELS.some((channel) => canPlayTvChannelHere(availability, channel.slug))).toBe(false);
  });
});

describe('the filter "only what plays on this device"', () => {
  it('is on by default where some channels cannot play, and remembers the viewer', () => {
    const iPhone = tvAvailability(CHANNELS, IPHONE);
    expect(tvPlayableFilter(iPhone, null)).toEqual({ offered: true, on: true });
    expect(tvPlayableFilter(iPhone, false)).toEqual({ offered: true, on: false });
    expect(tvPlayableFilter(iPhone, true)).toEqual({ offered: true, on: true });
  });

  it('is not offered where everything plays, or where nothing would be left', () => {
    expect(tvPlayableFilter(tvAvailability(CHANNELS, DESKTOP_CHROME), true)).toEqual({ offered: false, on: false });
    expect(tvPlayableFilter(tvAvailability(CHANNELS, NOTHING), null)).toEqual({ offered: false, on: false });
    // An add-on that marks no channel as clear yet.
    const unmarked = CHANNELS.map(({ slug, name, logo }) => ({ slug, name, logo }));
    expect(tvPlayableFilter(tvAvailability(unmarked, IPHONE), null)).toEqual({ offered: false, on: false });
  });
});
