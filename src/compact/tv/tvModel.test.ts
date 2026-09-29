import { describe, expect, it } from 'vitest';
import { buildProductionCsp } from '../../security/contentSecurityPolicy';
import {
  adjacentTvChannel,
  arrangeTvChannels,
  authorizeTvRequestUrl,
  buildTvUrl,
  cspAllowsConnect,
  DEFAULT_TV_BASE_URL,
  filterTvChannels,
  normalizeTvBaseUrl,
  normalizeTvFavourites,
  parseTvChannels,
  parseTvConfig,
  parseTvGuide,
  parseTvStream,
  redactTvUrl,
  resolveOnAir,
  serializeTvConfig,
  toggleTvFavourite,
  tvMonogram,
  tvStreamPath,
  type TvChannel,
} from './tvModel';

// A made-up token: the real one never appears in the code base.
const TOKEN = 'fake-Token_42';
const BASE = 'https://tv.example.test';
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

describe('service addresses and the token', () => {
  it('accepts a plain service address only', () => {
    expect(normalizeTvBaseUrl(' https://tv.example.test/ ')).toBe(BASE);
    expect(normalizeTvBaseUrl('https://tv.example.test:8443/digitv//')).toBe('https://tv.example.test:8443/digitv');
    expect(normalizeTvBaseUrl('https://user:pass@tv.example.test')).toBeNull();
    expect(normalizeTvBaseUrl(`https://tv.example.test/?token=${TOKEN}`)).toBeNull();
    expect(normalizeTvBaseUrl('https://tv.example.test/#x')).toBeNull();
    expect(normalizeTvBaseUrl('ftp://tv.example.test')).toBeNull();
    expect(normalizeTvBaseUrl('not a url')).toBeNull();
  });

  it('adds the token to the service API addresses', () => {
    const url = new URL(buildTvUrl(BASE, tvStreamPath('digi24'), TOKEN));
    expect(url.origin + url.pathname).toBe(`${BASE}/stream/digi24`);
    expect(url.searchParams.get('token')).toBe(TOKEN);
    expect(() => tvStreamPath('../channels')).toThrow();
  });

  it('gives Shaka the token for the service only, on the configured scheme', () => {
    const manifest = authorizeTvRequestUrl('http://tv.example.test/mpd/digi24', BASE, TOKEN);
    expect(manifest).toBe(`${BASE}/mpd/digi24?token=${TOKEN}`);
    const segment = authorizeTvRequestUrl(`${BASE}/s/digi24/seg-1.m4s?token=${TOKEN}`, BASE, TOKEN);
    expect(new URL(segment).searchParams.getAll('token')).toEqual([TOKEN]);
    const elsewhere = 'https://cdn.example.test/seg-1.m4s';
    expect(authorizeTvRequestUrl(elsewhere, BASE, TOKEN)).toBe(elsewhere);
    expect(authorizeTvRequestUrl('data:application/dash+xml,x', BASE, TOKEN)).toBe('data:application/dash+xml,x');
  });

  it('rebuilds the stream links on the configured service and nowhere else', () => {
    expect(
      parseTvStream({ stream: 'http://tv.example.test/mpd/digi24', drm: 'http://tv.example.test/drm/digi24' }, BASE),
    ).toEqual({ manifestUrl: `${BASE}/mpd/digi24`, licenseUrl: `${BASE}/drm/digi24` });
    expect(parseTvStream({ stream: '/mpd/tvr1', drm: null }, BASE)).toEqual({
      manifestUrl: `${BASE}/mpd/tvr1`,
      licenseUrl: null,
    });
    expect(parseTvStream({ stream: 'https://evil.example.test/mpd/x', drm: null }, BASE)).toBeNull();
    expect(parseTvStream({ stream: `${BASE}/mpd/x`, drm: 'https://evil.example.test/drm/x' }, BASE)).toBeNull();
    expect(parseTvStream({ error: 'upstream down' }, BASE)).toBeNull();
  });

  it('never lets the token into a string meant for a log', () => {
    const addresses = [
      buildTvUrl(BASE, '/channels', TOKEN),
      authorizeTvRequestUrl('http://tv.example.test/drm/digi24', BASE, TOKEN),
      `${BASE}/now?x=1&token=${TOKEN}#frag`,
      `not a url ?token=${TOKEN}&x=1`,
    ];
    for (const address of addresses) {
      const safe = redactTvUrl(address);
      expect(safe).not.toContain(TOKEN);
      expect(safe).toContain('token=redacted');
    }
  });
});

describe('shared configuration', () => {
  it('reads the stored settings and fills in the defaults', () => {
    expect(parseTvConfig({ version: 1, baseUrl: `${BASE}/`, token: ` ${TOKEN} `, favourites: ['tvr1', 'x y'] })).toEqual({
      baseUrl: BASE,
      token: TOKEN,
      favourites: ['tvr1'],
    });
    expect(parseTvConfig({ token: TOKEN, baseUrl: 'javascript:alert(1)' })?.baseUrl).toBe(DEFAULT_TV_BASE_URL);
  });

  it('is not set up without a usable token', () => {
    expect(parseTvConfig(undefined)).toBeNull();
    expect(parseTvConfig({ baseUrl: BASE })).toBeNull();
    expect(parseTvConfig({ baseUrl: BASE, token: '' })).toBeNull();
    expect(parseTvConfig({ baseUrl: BASE, token: 'two words' })).toBeNull();
  });

  it('writes what it reads', () => {
    const config = { baseUrl: BASE, token: TOKEN, favourites: ['digi24', 'digi24', 'tvr1'] };
    const stored = serializeTvConfig(config);
    expect(stored).toEqual({ version: 1, baseUrl: BASE, token: TOKEN, favourites: ['digi24', 'tvr1'] });
    expect(parseTvConfig(JSON.parse(JSON.stringify(stored)))).toEqual({ ...config, favourites: ['digi24', 'tvr1'] });
  });

  it('knows which addresses the page policy lets it fetch', () => {
    const production = buildProductionCsp(['https://ha.example.test']);
    const self = 'https://ha.example.test';
    expect(cspAllowsConnect(production, DEFAULT_TV_BASE_URL, self)).toBe(true);
    expect(cspAllowsConnect(production, `${DEFAULT_TV_BASE_URL}/digitv`, self)).toBe(true);
    expect(cspAllowsConnect(production, 'http://192.168.0.50:8091', self)).toBe(false);
    expect(cspAllowsConnect(production, 'https://other.example.test', self)).toBe(false);
    expect(cspAllowsConnect(production, self, self)).toBe(true);

    const development = "default-src 'self'; connect-src 'self' http: https: ws: wss:";
    expect(cspAllowsConnect(development, 'http://192.168.0.50:8091', self)).toBe(true);
    expect(cspAllowsConnect("default-src 'self'", BASE, self)).toBe(false);
    expect(cspAllowsConnect('connect-src *.example.test:8443', 'https://tv.example.test:8443', self)).toBe(true);
    expect(cspAllowsConnect('connect-src https://tv.example.test', 'https://tv.example.test:8443', self)).toBe(false);
    expect(cspAllowsConnect(null, BASE, self)).toBe(true);
  });
});
