import { TV_SERVICE_ORIGINS } from '../../security/contentSecurityPolicy';

/**
 * The pure half of the TV page: what the DigiTV service answers, turned into
 * values the page can trust, and the addresses the page asks it for.
 *
 * The service (an add-on on the Home Assistant host) wants `?token=` on every
 * request. The token is a secret shared by the household: it is appended at
 * the last moment and only to addresses of the configured service, and every
 * address that might end up in a log goes through `redactTvUrl` first.
 */

// Where the TV settings live in Casa UI's shared app configuration.
export const TV_APP_ID = 'tv.digitv';
export const DEFAULT_TV_BASE_URL: string = TV_SERVICE_ORIGINS[0];
const TV_CONFIG_VERSION = 1;

export type TvChannel = { slug: string; name: string; logo: string | null };

// Times in epoch milliseconds.
export type TvProgramme = { title: string; start: number; stop: number };
export type TvGuideEntry = { now: TvProgramme | null; next: TvProgramme | null };
export type TvGuide = ReadonlyMap<string, TvGuideEntry>;

export type TvConfig = { baseUrl: string; token: string; favourites: string[] };

// Slugs name channels in URLs (/stream/<slug>): letters, digits, - and _ only.
const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_FAVOURITES = 200;
const MAX_TITLE_LENGTH = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function isTvSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG_PATTERN.test(value);
}

// ── Service answers ─────────────────────────────────────────────────────────

// GET /channels → [{ slug, name, img }]. Logos are shown only from https
// addresses; anything else falls back to a monogram.
export function parseTvChannels(payload: unknown): TvChannel[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const channels: TvChannel[] = [];
  for (const candidate of payload) {
    if (!isRecord(candidate) || !isTvSlug(candidate.slug) || seen.has(candidate.slug)) continue;
    const name = cleanText(candidate.name, 80);
    if (!name) continue;
    seen.add(candidate.slug);
    channels.push({ slug: candidate.slug, name, logo: parseLogoUrl(candidate.img) });
  }
  return channels;
}

function parseLogoUrl(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function parseProgramme(value: unknown): TvProgramme | null {
  if (!isRecord(value)) return null;
  const title = cleanText(value.title, MAX_TITLE_LENGTH);
  const start = Number(value.start);
  const stop = Number(value.stop);
  if (!title || !Number.isFinite(start) || !Number.isFinite(stop) || stop <= start || start <= 0) return null;
  // The service answers in epoch seconds.
  return { title, start: start * 1000, stop: stop * 1000 };
}

// GET /now → { <slug>: { now: {title, start, stop} | null, next: … | null } }
export function parseTvGuide(payload: unknown): Map<string, TvGuideEntry> {
  const guide = new Map<string, TvGuideEntry>();
  if (!isRecord(payload)) return guide;
  for (const [slug, value] of Object.entries(payload)) {
    if (!isTvSlug(slug) || !isRecord(value)) continue;
    const now = parseProgramme(value.now);
    const next = parseProgramme(value.next);
    if (now || next) guide.set(slug, { now, next });
  }
  return guide;
}

export type TvOnAir = { now: TvProgramme | null; next: TvProgramme | null; progress: number | null };

/**
 * What is on at `nowMs`. The guide is refreshed every few minutes, so between
 * two refreshes the programme that was "next" may already have started.
 */
export function resolveOnAir(entry: TvGuideEntry | undefined, nowMs: number): TvOnAir {
  if (!entry) return { now: null, next: null, progress: null };
  const isOn = (programme: TvProgramme | null) =>
    Boolean(programme && programme.start <= nowMs && nowMs < programme.stop);
  const isUpcoming = (programme: TvProgramme | null) => Boolean(programme && programme.start > nowMs);

  let now: TvProgramme | null = null;
  let next: TvProgramme | null = null;
  if (isOn(entry.now)) {
    now = entry.now;
    next = isUpcoming(entry.next) ? entry.next : null;
  } else if (isOn(entry.next)) {
    now = entry.next;
  } else if (isUpcoming(entry.now)) {
    next = entry.now;
  } else if (isUpcoming(entry.next)) {
    next = entry.next;
  }
  const progress = now ? Math.min(1, Math.max(0, (nowMs - now.start) / (now.stop - now.start))) : null;
  return { now, next, progress };
}

// ── Favourites and order ────────────────────────────────────────────────────

export function normalizeTvFavourites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const slug of value) {
    if (isTvSlug(slug)) unique.add(slug);
    if (unique.size >= MAX_FAVOURITES) break;
  }
  return [...unique];
}

export function toggleTvFavourite(favourites: readonly string[], slug: string): string[] {
  if (!isTvSlug(slug)) return [...favourites];
  return favourites.includes(slug) ? favourites.filter((entry) => entry !== slug) : [...favourites, slug];
}

export type TvLineup = { favourites: TvChannel[]; others: TvChannel[]; ordered: TvChannel[] };

/**
 * Favourites first, then everything else. Both keep the service's own order,
 * which is the provider's channel numbering people already know.
 */
export function arrangeTvChannels(channels: readonly TvChannel[], favourites: readonly string[]): TvLineup {
  const favouriteSet = new Set(favourites);
  const favouriteChannels = channels.filter((channel) => favouriteSet.has(channel.slug));
  const others = channels.filter((channel) => !favouriteSet.has(channel.slug));
  return { favourites: favouriteChannels, others, ordered: [...favouriteChannels, ...others] };
}

// Channel up and down walk the lineup as shown and wrap around at the ends.
export function adjacentTvChannel(ordered: readonly TvChannel[], currentSlug: string | null, step: 1 | -1) {
  if (ordered.length === 0) return null;
  const index = ordered.findIndex((channel) => channel.slug === currentSlug);
  if (index === -1) return ordered[step === 1 ? 0 : ordered.length - 1];
  return ordered[(index + step + ordered.length) % ordered.length];
}

// Case and diacritics do not matter: "stiri" finds "Știrile zilei".
export function foldForSearch(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

export function filterTvChannels(
  channels: readonly TvChannel[],
  query: string,
  guide: TvGuide,
  nowMs: number,
): TvChannel[] {
  const needle = foldForSearch(query);
  if (!needle) return [...channels];
  return channels.filter((channel) => {
    if (foldForSearch(channel.name).includes(needle) || channel.slug.includes(needle)) return true;
    const title = resolveOnAir(guide.get(channel.slug), nowMs).now?.title;
    return Boolean(title && foldForSearch(title).includes(needle));
  });
}

// One or two letters for a channel whose logo did not load.
export function tvMonogram(name: string) {
  const words = name.split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word));
  const letters = words.slice(0, 2).map((word) => (word.match(/[\p{L}\d]/u)?.[0] ?? '').toLocaleUpperCase());
  return letters.join('') || '?';
}

// ── Addresses ───────────────────────────────────────────────────────────────

/**
 * The service address an administrator typed, as `https://host[:port][/path]`
 * without a trailing slash. No credentials, query or fragment: the token has
 * its own field and must not hide in the address.
 */
export function normalizeTvBaseUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

function withToken(url: URL, token: string) {
  url.searchParams.set('token', token);
  return url.href;
}

// An API address of the service: buildTvUrl(base, '/stream/digi24', token).
export function buildTvUrl(baseUrl: string, path: string, token: string) {
  const url = new URL(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
  return withToken(url, token);
}

export function tvStreamPath(slug: string) {
  if (!isTvSlug(slug)) throw new Error('Invalid channel');
  return `/stream/${encodeURIComponent(slug)}`;
}

/**
 * For Shaka's request filter: manifests, segments and licences of the service
 * get the token (and the configured scheme and port, in case the service built
 * its links from a proxy header that said http). Any other address is returned
 * untouched, so the token never leaves for another host.
 */
export function authorizeTvRequestUrl(uri: string, baseUrl: string, token: string) {
  let url: URL;
  let base: URL;
  try {
    base = new URL(baseUrl);
    url = new URL(uri, base);
  } catch {
    return uri;
  }
  if (url.hostname !== base.hostname || (url.protocol !== 'https:' && url.protocol !== 'http:')) return uri;
  url.protocol = base.protocol;
  url.port = base.port;
  return withToken(url, token);
}

export type TvStreamUrls = { manifestUrl: string; licenseUrl: string | null };

/**
 * GET /stream/<slug> → { stream: "<base>/mpd/<slug>", drm: "<base>/drm/<slug>" | null }.
 * Both links must point back at the configured service; they are rebuilt on
 * the configured origin so the page's CSP and the https scheme always hold.
 * Returns null when the answer is not a usable stream.
 */
export function parseTvStream(payload: unknown, baseUrl: string): TvStreamUrls | null {
  if (!isRecord(payload) || typeof payload.stream !== 'string') return null;
  const manifestUrl = rebaseOnService(payload.stream, baseUrl);
  if (!manifestUrl) return null;
  if (payload.drm === null || payload.drm === undefined || payload.drm === '') return { manifestUrl, licenseUrl: null };
  const licenseUrl = typeof payload.drm === 'string' ? rebaseOnService(payload.drm, baseUrl) : null;
  return licenseUrl ? { manifestUrl, licenseUrl } : null;
}

function rebaseOnService(value: string, baseUrl: string) {
  try {
    const base = new URL(baseUrl);
    const url = new URL(value, base);
    if (url.hostname !== base.hostname) return null;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.protocol = base.protocol;
    url.port = base.port;
    url.searchParams.delete('token');
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

// An address fit for a log line or an error message: the token is gone.
export function redactTvUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.searchParams.has('token')) url.searchParams.set('token', 'redacted');
    return url.href;
  } catch {
    return value.replace(/([?&]token=)[^&#\s]*/gi, '$1redacted');
  }
}

// ── Shared configuration ────────────────────────────────────────────────────

// Printable ASCII without spaces: what fits in a query string as typed.
export function isValidTvToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{1,256}$/.test(value);
}

// The 'tv.digitv' entry of the shared app configuration. Null means the TV is
// not set up: without a token there is nothing the page can ask the service.
export function parseTvConfig(value: unknown): TvConfig | null {
  if (!isRecord(value)) return null;
  const token = typeof value.token === 'string' ? value.token.trim() : '';
  if (!isValidTvToken(token)) return null;
  return {
    baseUrl: normalizeTvBaseUrl(value.baseUrl) ?? DEFAULT_TV_BASE_URL,
    token,
    favourites: normalizeTvFavourites(value.favourites),
  };
}

export function serializeTvConfig(config: TvConfig) {
  return {
    version: TV_CONFIG_VERSION,
    baseUrl: config.baseUrl,
    token: config.token,
    favourites: normalizeTvFavourites(config.favourites),
  };
}

// ── Page CSP ────────────────────────────────────────────────────────────────

/**
 * Whether a Content-Security-Policy lets the page fetch from `url`, so the
 * setup sheet can say so before an administrator saves an address the page
 * could never reach. Understands the source forms Casa UI's policies use:
 * 'self', '*', scheme sources ("https:") and host sources with an optional
 * "*." prefix and port.
 */
export function cspAllowsConnect(policy: string | null | undefined, url: string, selfOrigin: string) {
  if (!policy || !policy.trim()) return true;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  const directives = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
  }
  const sources = directives.get('connect-src') ?? directives.get('default-src');
  if (!sources) return true;
  return sources.some((source) => sourceMatches(source, target, selfOrigin));
}

function sourceMatches(source: string, target: URL, selfOrigin: string) {
  const value = source.toLowerCase();
  if (value === "'self'") return target.origin === selfOrigin;
  if (value === '*') return target.protocol === 'https:' || target.protocol === 'http:';
  if (/^[a-z][a-z0-9+.-]*:$/.test(value)) return target.protocol === value;
  const match = value.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?(\/.*)?$/);
  if (!match) return false;
  const [, scheme, wildcard, host, port] = match;
  if (scheme && `${scheme}:` !== target.protocol) return false;
  const hostMatches = wildcard ? target.hostname.endsWith(`.${host}`) : target.hostname === host;
  if (!hostMatches) return false;
  if (port === '*') return true;
  const defaultPort = target.protocol === 'https:' ? '443' : target.protocol === 'http:' ? '80' : '';
  return (port ?? defaultPort) === (target.port || defaultPort);
}
