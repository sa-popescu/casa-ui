import {
  isTvUnavailableReason,
  parseTvChannels,
  parseTvGuide,
  parseTvStream,
  tvStreamPath,
  type TvChannel,
  type TvGuideEntry,
  type TvStreamUrls,
} from './tvModel';
import type { TvRelay } from './tvRelay';

/**
 * Requests to the DigiTV add-on, through Casa UI's relay in Home Assistant.
 * They go to the page's own origin (/api/casaui/tv/<session>/...), so the TV
 * works wherever Home Assistant does. Messages name the path asked for, never
 * the session, which is a credential.
 */

// The relay may wait on the add-on, which may wait on its own upstream.
export const TV_CHANNELS_TIMEOUT_MS = 15_000;
const TV_GUIDE_TIMEOUT_MS = 20_000;
const TV_STREAM_TIMEOUT_MS = 20_000;

/**
 * Why the relay gave nothing usable:
 * - offline: Home Assistant is not connected or not reachable from here;
 * - not_installed, stopped: the add-on is missing or not running;
 * - unreachable: the add-on runs but does not answer Home Assistant in time;
 * - error: anything else (an older integration, an unexpected answer).
 */
export type TvRequestFailure = 'offline' | 'not_installed' | 'stopped' | 'unreachable' | 'error';

export class TvRequestError extends Error {
  constructor(
    readonly failure: TvRequestFailure,
    message: string,
  ) {
    super(message);
    this.name = 'TvRequestError';
  }
}

export type TvChannelsResult =
  | { status: 'ready'; channels: TvChannel[] }
  | { status: TvRequestFailure };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function readReason(response: Response) {
  try {
    const body: unknown = await response.json();
    return isRecord(body) ? body.reason : null;
  } catch {
    return null;
  }
}

// The relay's own error answers: 503 with the add-on's state, 502 or 504 when
// the add-on does not answer.
async function failureOfResponse(response: Response): Promise<TvRequestFailure> {
  if (response.status === 504) return 'unreachable';
  if (response.status !== 502 && response.status !== 503) return 'error';
  const reason = await readReason(response);
  if (response.status === 503 && isTvUnavailableReason(reason)) return reason;
  return reason === 'unreachable' ? 'unreachable' : 'error';
}

async function fetchRelay(url: string, path: string, timeoutMs: number, signal?: AbortSignal) {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    // A timeout means the relay is waiting on the add-on; anything else means
    // Home Assistant itself did not answer.
    throw new TvRequestError(timedOut ? 'unreachable' : 'offline', `No answer for ${path}`);
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

/**
 * GET <prefix><path> as JSON. A 403 means the relay no longer knows the
 * session (Home Assistant restarted, or it expired): one new session is asked
 * for and the request made once more.
 */
async function requestRelayJson(relay: TvRelay, path: string, timeoutMs: number, signal?: AbortSignal) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const state = await relay.session({ fresh: attempt > 0 });
    signal?.throwIfAborted();
    if (state.status !== 'available') throw new TvRequestError(state.status, `No TV session for ${path}: ${state.status}`);
    const { prefix, mediaPrefix } = state.session;
    const response = await fetchRelay(`${prefix}${path}`, path, timeoutMs, signal);
    if (response.status === 403 && attempt === 0) continue;
    if (!response.ok) {
      throw new TvRequestError(await failureOfResponse(response), `HTTP ${response.status} for ${path}`);
    }
    try {
      return { payload: (await response.json()) as unknown, prefix, mediaPrefix };
    } catch {
      throw new TvRequestError('error', `Invalid JSON for ${path}`);
    }
  }
  throw new TvRequestError('error', `The TV relay refused a new session for ${path}`);
}

export function failureOf(error: unknown): TvRequestFailure {
  return error instanceof TvRequestError ? error.failure : 'error';
}

export async function loadTvChannels(relay: TvRelay, signal?: AbortSignal): Promise<TvChannelsResult> {
  try {
    const { payload } = await requestRelayJson(relay, '/channels', TV_CHANNELS_TIMEOUT_MS, signal);
    return Array.isArray(payload) ? { status: 'ready', channels: parseTvChannels(payload) } : { status: 'error' };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: failureOf(error) };
  }
}

// Best effort: without the guide the tiles simply show no programme.
export async function loadTvGuide(relay: TvRelay, signal?: AbortSignal): Promise<Map<string, TvGuideEntry> | null> {
  try {
    const { payload } = await requestRelayJson(relay, '/now', TV_GUIDE_TIMEOUT_MS, signal);
    return parseTvGuide(payload);
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

// The manifest and licence addresses of a channel, and its clear stream if it
// has one (on the media prefix), absolute on this origin.
export async function resolveTvStream(relay: TvRelay, slug: string, signal?: AbortSignal): Promise<TvStreamUrls> {
  const path = tvStreamPath(slug);
  const { payload, prefix, mediaPrefix } = await requestRelayJson(relay, path, TV_STREAM_TIMEOUT_MS, signal);
  const stream = parseTvStream(payload, prefix, window.location.origin, mediaPrefix);
  if (!stream) throw new TvRequestError('error', `No stream for channel ${slug}`);
  return stream;
}
