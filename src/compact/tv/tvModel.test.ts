import { describe, expect, it } from 'vitest';
import {
  adjacentTvChannel,
  arrangeTvChannels,
  filterTvChannels,
  hasLegacyTvServiceFields,
  normalizeTvFavourites,
  parseTvChannels,
  parseTvConfig,
  parseTvGuide,
  parseTvSessionAnswer,
  parseTvStream,
  resolveOnAir,
  serializeTvConfig,
  toggleTvFavourite,
  tvMonogram,
  tvSessionId,
  tvStreamPath,
  type TvChannel,
} from './tvModel';

const ORIGIN = 'https://ha.example.test';
const LOGO = 'https://logos.example.test/digi24.png?a=1';

const channel = (slug: string, name = slug.toUpperCase()): TvChannel => ({ slug, name, logo: null });

describe('channel list', () => {
  it('keeps valid channels in the service order, once each', () => {
    const channels = parseTvChannels([
      { slug: 'digi24', name: ' Digi 24 ', img: LOGO },
      { slug: 'digi24', name: 'Duplicate', img: '' },
      { slug: 'tvr1', name: 'TVR 1', img: 'http://insecure.example.test/tvr1.png' },
      { slug: '../etc', name: 'Path', img: '' },
      { slug: 'has space', name: 'Space', img: '' },
      // The relay takes lower-case letters, digits and "-" only.
      { slug: 'Digi_24', name: 'Upper', img: '' },
      { slug: 'empty', name: '   ', img: '' },
      { slug: 'script', name: 'Script', img: 'javascript:alert(1)' },
      null,
      'digi',
    ]);
    expect(channels).toEqual([
      { slug: 'digi24', name: 'Digi 24', logo: LOGO },
      { slug: 'tvr1', name: 'TVR 1', logo: null },
      { slug: 'script', name: 'Script', logo: null },
    ]);
  });

  it('marks the channels with an official clear stream', () => {
    expect(
      parseTvChannels([
        { slug: 'digi24', name: 'Digi 24', img: '', clear: true },
        { slug: 'digisport1', name: 'Digi Sport 1', img: '' },
        { slug: 'tvr1', name: 'TVR 1', img: '', clear: 'yes' },
      ]),
    ).toEqual([
      { slug: 'digi24', name: 'Digi 24', logo: null, clear: true },
      { slug: 'digisport1', name: 'Digi Sport 1', logo: null },
      { slug: 'tvr1', name: 'TVR 1', logo: null },
    ]);
  });

  it('answers an empty list to anything but an array', () => {
    expect(parseTvChannels({ channels: [] })).toEqual([]);
    expect(parseTvChannels(null)).toEqual([]);
  });

  it('makes a monogram when there is no logo', () => {
    expect(tvMonogram('Digi Sport 1')).toBe('DS');
    expect(tvMonogram('TVR')).toBe('T');
    expect(tvMonogram('— —')).toBe('?');
  });
});

describe('now and next', () => {
  const guide = parseTvGuide({
    digi24: {
      now: { title: '  Știrile   zilei ', start: 1_000, stop: 2_000 },
      next: { title: 'Ediție specială', start: 2_000, stop: 3_000 },
    },
    film: { now: null, next: { title: 'Cercul de foc', start: 5_000, stop: 6_000 } },
    broken: { now: { title: 'Backwards', start: 2_000, stop: 1_000 }, next: { title: '', start: 1, stop: 2 } },
    'bad slug': { now: { title: 'X', start: 1, stop: 2 } },
  });

  it('reads the guide in milliseconds and drops what cannot be shown', () => {
    expect(guide.get('digi24')).toEqual({
      now: { title: 'Știrile zilei', start: 1_000_000, stop: 2_000_000 },
      next: { title: 'Ediție specială', start: 2_000_000, stop: 3_000_000 },
    });
    expect(guide.get('film')?.now).toBeNull();
    expect(guide.has('broken')).toBe(false);
    expect(guide.has('bad slug')).toBe(false);
    expect(parseTvGuide([]).size).toBe(0);
  });

  it('shows what is on, how far along it is and what follows', () => {
    const onAir = resolveOnAir(guide.get('digi24'), 1_500_000);
    expect(onAir.now?.title).toBe('Știrile zilei');
    expect(onAir.next?.title).toBe('Ediție specială');
    expect(onAir.progress).toBeCloseTo(0.5);
  });

  it('moves on to the next programme before the guide is refreshed', () => {
    const onAir = resolveOnAir(guide.get('digi24'), 2_250_000);
    expect(onAir.now?.title).toBe('Ediție specială');
    expect(onAir.next).toBeNull();
    expect(onAir.progress).toBeCloseTo(0.25);
  });

  it('shows only what comes next when nothing is on, and nothing once all is over', () => {
    expect(resolveOnAir(guide.get('film'), 4_000_000)).toEqual({
      now: null,
      next: { title: 'Cercul de foc', start: 5_000_000, stop: 6_000_000 },
      progress: null,
    });
    expect(resolveOnAir(guide.get('digi24'), 9_000_000)).toEqual({ now: null, next: null, progress: null });
    expect(resolveOnAir(undefined, 0)).toEqual({ now: null, next: null, progress: null });
  });
});

describe('favourites and order', () => {
  const lineup = [channel('digisport1'), channel('digi24'), channel('tvr1'), channel('hbo')];

  it('keeps a clean list of slugs', () => {
    expect(normalizeTvFavourites(['tvr1', 'tvr1', '../x', 7, 'digi24'])).toEqual(['tvr1', 'digi24']);
    expect(normalizeTvFavourites('tvr1')).toEqual([]);
  });

  it('adds and removes a favourite', () => {
    expect(toggleTvFavourite(['tvr1'], 'digi24')).toEqual(['tvr1', 'digi24']);
    expect(toggleTvFavourite(['tvr1', 'digi24'], 'tvr1')).toEqual(['digi24']);
    expect(toggleTvFavourite(['tvr1'], 'not valid')).toEqual(['tvr1']);
  });

  it('puts favourites first, both parts in the service order', () => {
    const arranged = arrangeTvChannels(lineup, ['hbo', 'digi24', 'gone']);
    expect(arranged.favourites.map((entry) => entry.slug)).toEqual(['digi24', 'hbo']);
    expect(arranged.others.map((entry) => entry.slug)).toEqual(['digisport1', 'tvr1']);
    expect(arranged.ordered.map((entry) => entry.slug)).toEqual(['digi24', 'hbo', 'digisport1', 'tvr1']);
  });

  it('steps through the lineup as shown and wraps around', () => {
    const { ordered } = arrangeTvChannels(lineup, ['hbo']);
    expect(adjacentTvChannel(ordered, 'hbo', 1)?.slug).toBe('digisport1');
    expect(adjacentTvChannel(ordered, 'hbo', -1)?.slug).toBe('tvr1');
    expect(adjacentTvChannel(ordered, 'tvr1', 1)?.slug).toBe('hbo');
    expect(adjacentTvChannel(ordered, 'missing', -1)?.slug).toBe('tvr1');
    expect(adjacentTvChannel([], 'hbo', 1)).toBeNull();
  });

  it('searches names and what is on, ignoring case and diacritics', () => {
    const guide = parseTvGuide({ digi24: { now: { title: 'Știrile zilei', start: 1, stop: 10 } } });
    const channels = [channel('digi24', 'Digi 24'), channel('tvr1', 'TVR 1')];
    expect(filterTvChannels(channels, 'stiri', guide, 5_000).map((entry) => entry.slug)).toEqual(['digi24']);
    expect(filterTvChannels(channels, 'tvr', guide, 5_000).map((entry) => entry.slug)).toEqual(['tvr1']);
    expect(filterTvChannels(channels, '  ', guide, 5_000)).toHaveLength(2);
    // Once the programme is over, its title no longer matches.
    expect(filterTvChannels(channels, 'stiri', guide, 20_000)).toEqual([]);
  });
});

describe('relay sessions', () => {
  const PREFIX = `/api/casaui/tv/${'aB3_-'.repeat(8)}xyz`;

  it('reads an offered session, with its expiry in milliseconds', () => {
    expect(parseTvSessionAnswer({ available: true, prefix: PREFIX, expires_at: 1_790_000_000 })).toEqual({
      available: true,
      prefix: PREFIX,
      expiresAt: 1_790_000_000_000,
    });
    expect(tvSessionId(PREFIX)).toBe(`${'aB3_-'.repeat(8)}xyz`);
  });

  it('reads the media prefix, which reaches the clear streams only', () => {
    const MEDIA = `/api/casaui/tv/${'mM9_-'.repeat(8)}xyz`;
    expect(parseTvSessionAnswer({ available: true, prefix: PREFIX, media_prefix: MEDIA, expires_at: 1 })).toEqual({
      available: true,
      prefix: PREFIX,
      mediaPrefix: MEDIA,
      expiresAt: 1_000,
    });
    // A malformed one, or the session prefix itself, is left out.
    for (const media of ['https://evil.example.test/api/casaui/tv/x', '/api/casaui/tv/short', PREFIX, 42]) {
      expect(parseTvSessionAnswer({ available: true, prefix: PREFIX, media_prefix: media, expires_at: 1 })).toEqual({
        available: true,
        prefix: PREFIX,
        expiresAt: 1_000,
      });
    }
    // The clear link moves onto the media prefix, the others stay on the session.
    const ORIGIN_HERE = 'https://ha.example.test';
    expect(
      parseTvStream(
        { stream: `${PREFIX}/mpd/digi24`, drm: null, clear: `${PREFIX}/hls/digi24/index.m3u8` },
        PREFIX,
        ORIGIN_HERE,
        MEDIA,
      ),
    ).toEqual({
      manifestUrl: `${ORIGIN_HERE}${PREFIX}/mpd/digi24`,
      licenseUrl: null,
      clearUrl: `${ORIGIN_HERE}${MEDIA}/hls/digi24/index.m3u8`,
    });
  });

  it('reads why there is no TV', () => {
    for (const reason of ['not_installed', 'stopped', 'unreachable'] as const) {
      expect(parseTvSessionAnswer({ available: false, reason })).toEqual({ available: false, reason });
    }
  });

  it('refuses anything else', () => {
    for (const payload of [
      null,
      'yes',
      { available: true, prefix: 'https://evil.example.test/api/casaui/tv/x', expires_at: 1 },
      { available: true, prefix: '/api/casaui/tv/short', expires_at: 1 },
      { available: true, prefix: `${PREFIX}/extra`, expires_at: 1 },
      { available: true, prefix: PREFIX, expires_at: 'soon' },
      { available: true, prefix: PREFIX },
      { available: false, reason: 'broken' },
      { available: 'true', prefix: PREFIX, expires_at: 1 },
    ]) {
      expect(parseTvSessionAnswer(payload)).toBeNull();
    }
  });

  it('keeps stream links under the session prefix on this origin', () => {
    expect(
      parseTvStream({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24` }, PREFIX, ORIGIN),
    ).toEqual({ manifestUrl: `${ORIGIN}${PREFIX}/mpd/digi24`, licenseUrl: `${ORIGIN}${PREFIX}/drm/digi24`, clearUrl: null });
    expect(parseTvStream({ stream: `${PREFIX}/mpd/tvr1`, drm: null }, PREFIX, ORIGIN)).toEqual({
      manifestUrl: `${ORIGIN}${PREFIX}/mpd/tvr1`,
      licenseUrl: null,
      clearUrl: null,
    });
    expect(parseTvStream({ stream: `https://evil.example.test${PREFIX}/mpd/x`, drm: null }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ stream: 'http://casaui-tv.invalid/mpd/x', drm: null }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ stream: `${PREFIX}/../other/mpd/x`, drm: null }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ stream: '/api/casaui/tv/other/mpd/x', drm: null }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ stream: `${PREFIX}/mpd/x`, drm: 'https://evil.example.test/drm/x' }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ error: 'upstream down' }, PREFIX, ORIGIN)).toBeNull();
  });

  it('reads the official clear stream of the channels that have one', () => {
    const clear = `${PREFIX}/hls/digi24/index.m3u8`;
    expect(
      parseTvStream({ stream: `${PREFIX}/mpd/digi24`, drm: `${PREFIX}/drm/digi24`, clear }, PREFIX, ORIGIN),
    ).toEqual({
      manifestUrl: `${ORIGIN}${PREFIX}/mpd/digi24`,
      licenseUrl: `${ORIGIN}${PREFIX}/drm/digi24`,
      clearUrl: `${ORIGIN}${clear}`,
    });
    // Digi's link service failed: the clear stream alone still plays.
    expect(parseTvStream({ stream: null, drm: null, clear }, PREFIX, ORIGIN)).toEqual({
      manifestUrl: null,
      licenseUrl: null,
      clearUrl: `${ORIGIN}${clear}`,
    });
    // A clear link must stay under the session's /hls/; a bad one is ignored.
    for (const bad of [
      'https://tvr-1.lg.mncdn.com/tvr1/smil:tvr1.smil/index.m3u8',
      'http://casaui-tv.invalid/hls/digi24/index.m3u8',
      `${PREFIX}/mpd/digi24`,
      `${PREFIX}/hls/../mpd/x`,
      '/api/casaui/tv/other/hls/digi24/index.m3u8',
    ]) {
      expect(parseTvStream({ stream: `${PREFIX}/mpd/digi24`, drm: null, clear: bad }, PREFIX, ORIGIN)?.clearUrl).toBeNull();
      expect(parseTvStream({ stream: null, drm: null, clear: bad }, PREFIX, ORIGIN)).toBeNull();
    }
    // Without a manifest there is nothing a licence could be for.
    expect(parseTvStream({ stream: null, drm: `${PREFIX}/drm/digi24`, clear }, PREFIX, ORIGIN)).toBeNull();
    expect(parseTvStream({ stream: null, drm: null }, PREFIX, ORIGIN)).toBeNull();
  });

  it('builds the stream path of a valid channel only', () => {
    expect(tvStreamPath('digi24')).toBe('/stream/digi24');
    expect(() => tvStreamPath('../channels')).toThrow();
    expect(() => tvStreamPath('Digi24')).toThrow();
  });
});

describe('shared configuration', () => {
  it('reads the household favourites', () => {
    expect(parseTvConfig({ version: 2, favourites: ['tvr1', 'x y', 'tvr1'] })).toEqual({ favourites: ['tvr1'] });
    expect(parseTvConfig({ version: 2 })).toEqual({ favourites: [] });
    expect(parseTvConfig(undefined)).toBeNull();
  });

  it('writes the favourites alone', () => {
    const stored = serializeTvConfig({ favourites: ['digi24', 'digi24', 'tvr1'] });
    expect(stored).toEqual({ version: 2, favourites: ['digi24', 'tvr1'] });
    expect(parseTvConfig(JSON.parse(JSON.stringify(stored)))).toEqual({ favourites: ['digi24', 'tvr1'] });
  });

  it('recognises an entry that still holds the old address and token', () => {
    expect(hasLegacyTvServiceFields({ version: 1, baseUrl: 'https://tv.example.test', token: 'x', favourites: [] })).toBe(true);
    expect(hasLegacyTvServiceFields({ version: 1, token: 'x' })).toBe(true);
    expect(hasLegacyTvServiceFields({ version: 2, favourites: [] })).toBe(false);
    expect(hasLegacyTvServiceFields(null)).toBe(false);
    // The old entry reads as its favourites only.
    expect(parseTvConfig({ version: 1, baseUrl: 'https://tv.example.test', token: 'x', favourites: ['tvr1'] })).toEqual({
      favourites: ['tvr1'],
    });
  });
});
