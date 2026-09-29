import {
  buildTvUrl,
  parseTvChannels,
  parseTvGuide,
  parseTvStream,
  redactTvUrl,
  tvStreamPath,
  type TvChannel,
  type TvConfig,
  type TvGuideEntry,
  type TvStreamUrls,
} from './tvModel';

/**
 * Requests to the DigiTV service. It answers on the home network only: away
 * from home its name resolves to a private address nobody answers on, so the
 * channel list is asked for with a short timeout and a failure to connect is
 * reported as "not at home" rather than as a broken service.
 */

// The channel list is the reachability probe; the add-on itself asks its
// upstream with a 10 s timeout, but on the LAN it answers well within this.
export const TV_CHANNELS_TIMEOUT_MS = 5_000;
const TV_GUIDE_TIMEOUT_MS = 10_000;
const TV_STREAM_TIMEOUT_MS = 15_000;

export type TvRequestFailure = 'unreachable' | 'unauthorized' | 'error';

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

async function requestJson(url: string, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  // Only this form of the address may appear in messages.
  const safeUrl = redactTvUrl(url);
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new TvRequestError('unreachable', `Offline: ${safeUrl}`);
    }
    let response: Response;
    try {
      response = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      // A timeout, a refused connection or a name that does not resolve.
      throw new TvRequestError('unreachable', `No answer from ${safeUrl}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new TvRequestError('unauthorized', `HTTP ${response.status} from ${safeUrl}`);
    }
    if (!response.ok) {
      throw new TvRequestError('error', `HTTP ${response.status} from ${safeUrl}`);
    }
    try {
      return await response.json();
    } catch {
      throw new TvRequestError('error', `Invalid JSON from ${safeUrl}`);
    }
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function failureOf(error: unknown): TvRequestFailure {
  return error instanceof TvRequestError ? error.failure : 'error';
}

export async function loadTvChannels(config: TvConfig, signal?: AbortSignal): Promise<TvChannelsResult> {
  try {
    const payload = await requestJson(buildTvUrl(config.baseUrl, '/channels', config.token), TV_CHANNELS_TIMEOUT_MS, signal);
    const channels = parseTvChannels(payload);
    return Array.isArray(payload) ? { status: 'ready', channels } : { status: 'error' };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: failureOf(error) };
  }
}

// Best effort: without the guide the tiles simply show no programme.
export async function loadTvGuide(config: TvConfig, signal?: AbortSignal): Promise<Map<string, TvGuideEntry> | null> {
  try {
    const payload = await requestJson(buildTvUrl(config.baseUrl, '/now', config.token), TV_GUIDE_TIMEOUT_MS, signal);
    return parseTvGuide(payload);
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

// The manifest and licence addresses of a channel, without the token: Shaka's
// request filter adds it to every request it makes to the service.
export async function resolveTvStream(config: TvConfig, slug: string, signal?: AbortSignal): Promise<TvStreamUrls> {
  const payload = await requestJson(
    buildTvUrl(config.baseUrl, tvStreamPath(slug), config.token),
    TV_STREAM_TIMEOUT_MS,
    signal,
  );
  const stream = parseTvStream(payload, config.baseUrl);
  if (!stream) throw new TvRequestError('error', `No stream for channel ${slug}`);
  return stream;
}
