/**
 * The pure half of the TV page: what the DigiTV add-on answers, turned into
 * values the page can trust.
 *
 * The page never talks to the add-on itself. It asks Home Assistant for a
 * relay session (casaui/tv/session) and fetches everything under that
 * session's prefix, /api/casaui/tv/<session>/..., on Home Assistant's own
 * origin. The add-on's token stays inside Home Assistant.
 */

// Where the household's favourites live in Casa UI's shared app configuration.
export const TV_APP_ID = 'tv.digitv';
// Version 1 also held the add-on's address and token.
const TV_CONFIG_VERSION = 2;

// `clear`: the channel also has an official unencrypted stream, which devices
// without Widevine (iPhone, iPad) can play. Set only when true.
export type TvChannel = { slug: string; name: string; logo: string | null; clear?: true };

// Times in epoch milliseconds.
export type TvProgramme = { title: string; start: number; stop: number };
export type TvGuideEntry = { now: TvProgramme | null; next: TvProgramme | null };
export type TvGuide = ReadonlyMap<string, TvGuideEntry>;

export type TvConfig = { favourites: string[] };

// Slugs name channels in the relay's paths (/stream/<slug>). The relay and the
// add-on accept the same shape: lower-case letters, digits and "-".
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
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

// GET /channels → [{ slug, name, img, clear? }]. Logos are shown only from
// https addresses; anything else falls back to a monogram.
export function parseTvChannels(payload: unknown): TvChannel[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const channels: TvChannel[] = [];
  for (const candidate of payload) {
    if (!isRecord(candidate) || !isTvSlug(candidate.slug) || seen.has(candidate.slug)) continue;
    const name = cleanText(candidate.name, 80);
    if (!name) continue;
    seen.add(candidate.slug);
    const channel: TvChannel = { slug: candidate.slug, name, logo: parseLogoUrl(candidate.img) };
    if (candidate.clear === true) channel.clear = true;
    channels.push(channel);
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

// ── Relay sessions and links ────────────────────────────────────────────────

export type TvUnavailableReason = 'not_installed' | 'stopped' | 'unreachable';

// `mediaPrefix`: /api/casaui/tv/<media id>, which reaches the clear HLS
// streams only. It is what a <video src> may show in the page; the session
// prefix never is. Missing from an older integration.
export type TvSessionAnswer =
  | { available: true; prefix: string; mediaPrefix?: string; expiresAt: number }
  | { available: false; reason: TvUnavailableReason };

// /api/casaui/tv/<session>, the session being 43 URL-safe characters.
const RELAY_PREFIX_PATTERN = /^\/api\/casaui\/tv\/[A-Za-z0-9_-]{43}$/;
const UNAVAILABLE_REASONS: readonly string[] = ['not_installed', 'stopped', 'unreachable'];

export function isTvUnavailableReason(value: unknown): value is TvUnavailableReason {
  return typeof value === 'string' && UNAVAILABLE_REASONS.includes(value);
}

/**
 * The answer of casaui/tv/session: { available: true, prefix, media_prefix?,
 * expires_at } with expires_at in epoch seconds, or { available: false, reason }.
 * Null for anything else; a malformed media prefix is left out.
 */
export function parseTvSessionAnswer(payload: unknown): TvSessionAnswer | null {
  if (!isRecord(payload)) return null;
  if (payload.available === true) {
    const expiresAt = Number(payload.expires_at);
    if (typeof payload.prefix !== 'string' || !RELAY_PREFIX_PATTERN.test(payload.prefix)) return null;
    if (!Number.isFinite(expiresAt) || expiresAt <= 0) return null;
    const answer: TvSessionAnswer = { available: true, prefix: payload.prefix, expiresAt: expiresAt * 1000 };
    const media = payload.media_prefix;
    if (typeof media === 'string' && RELAY_PREFIX_PATTERN.test(media) && media !== payload.prefix) answer.mediaPrefix = media;
    return answer;
  }
  if (payload.available === false && isTvUnavailableReason(payload.reason)) {
    return { available: false, reason: payload.reason };
  }
  return null;
}

// The session id, sent back to renew the session.
export function tvSessionId(prefix: string) {
  return prefix.slice(prefix.lastIndexOf('/') + 1);
}

export function tvStreamPath(slug: string) {
  if (!isTvSlug(slug)) throw new Error('Invalid channel');
  return `/stream/${encodeURIComponent(slug)}`;
}

// The DASH manifest and its licence (null for a channel in the clear), and the
// official clear HLS stream of the few channels that have one. At least one
// of manifestUrl and clearUrl is set.
export type TvStreamUrls = { manifestUrl: string | null; licenseUrl: string | null; clearUrl: string | null };

function isAbsent(value: unknown) {
  return value === null || value === undefined || value === '';
}

/**
 * GET <prefix>/stream/<slug> → { stream: "<prefix>/mpd/<slug>", drm: "<prefix>/drm/<slug>" | null,
 * clear?: "<prefix>/hls/<slug>/index.m3u8" }. A channel with a clear stream may
 * answer stream and drm null when Digi's link service fails. Every link must
 * stay under the session prefix on the page's own origin, which is where the
 * relay answers; they are returned absolute, for Shaka and the video element.
 * A clear link that does not is ignored; null when nothing usable is left.
 * With a media prefix, the clear link is moved onto it (see TvSessionAnswer).
 */
export function parseTvStream(
  payload: unknown,
  prefix: string,
  origin: string,
  mediaPrefix?: string,
): TvStreamUrls | null {
  if (!isRecord(payload)) return null;
  const clearOnSession = typeof payload.clear === 'string' ? relayUrl(payload.clear, prefix, origin, '/hls/') : null;
  const clearUrl =
    clearOnSession && mediaPrefix
      ? `${new URL(origin).origin}${mediaPrefix}${new URL(clearOnSession).pathname.slice(prefix.length)}`
      : clearOnSession;
  if (isAbsent(payload.stream)) {
    return clearUrl && isAbsent(payload.drm) ? { manifestUrl: null, licenseUrl: null, clearUrl } : null;
  }
  const manifestUrl = typeof payload.stream === 'string' ? relayUrl(payload.stream, prefix, origin) : null;
  if (!manifestUrl) return null;
  if (isAbsent(payload.drm)) return { manifestUrl, licenseUrl: null, clearUrl };
  const licenseUrl = typeof payload.drm === 'string' ? relayUrl(payload.drm, prefix, origin) : null;
  return licenseUrl ? { manifestUrl, licenseUrl, clearUrl } : null;
}

function relayUrl(value: string, prefix: string, origin: string, below = '/') {
  try {
    const base = new URL(origin);
    const url = new URL(value, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(`${prefix}${below}`)) return null;
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

// ── Shared configuration ────────────────────────────────────────────────────

// The 'tv.digitv' entry of the shared app configuration. Null when there is none.
export function parseTvConfig(value: unknown): TvConfig | null {
  if (!isRecord(value)) return null;
  return { favourites: normalizeTvFavourites(value.favourites) };
}

// Whether an entry still carries the add-on's address or token (version 1),
// which an administrator's next visit rewrites away.
export function hasLegacyTvServiceFields(value: unknown) {
  return isRecord(value) && ('token' in value || 'baseUrl' in value);
}

export function serializeTvConfig(config: TvConfig) {
  return { version: TV_CONFIG_VERSION, favourites: normalizeTvFavourites(config.favourites) };
}
