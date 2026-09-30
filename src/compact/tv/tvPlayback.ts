import type { TvStreamUrls } from './tvModel';

/**
 * Playback rules of the TV player that do not need a browser: which way a
 * channel is played on this device, how Shaka is configured, which errors are
 * worth another attempt, and how often.
 *
 * The configuration mirrors the DigiTV add-on's own panel
 * (/addons/digitv_m3u/index.html on the Home Assistant host), which is tuned
 * for the add-on's proxy: a quick start, a long buffer ahead to absorb proxy
 * jitter, short retries, and a Widevine setup that lets every device pick its
 * own security level.
 */

export const WIDEVINE_KEY_SYSTEM = 'com.widevine.alpha';
export const DASH_MIME_TYPE = 'application/dash+xml';
// What Shaka is told a clear stream is; Safari's own player needs no type.
export const HLS_MIME_TYPE = 'application/x-mpegurl';

// What this browser can play (see tvDeviceSupport.ts).
export type TvPlaybackSupport = { widevine: boolean; nativeHls: boolean; mediaSource: boolean };

/**
 * One way to play a channel:
 * - dash: the Digi DASH stream through Shaka, with its Widevine licence;
 * - hls-shaka: the channel's official clear HLS stream through Shaka (MSE);
 * - hls-native: the same through the browser's own player, a <video src>.
 */
export type TvPlaybackRoute =
  | { kind: 'dash'; url: string; licenseUrl: string | null }
  | { kind: 'hls-shaka'; url: string }
  | { kind: 'hls-native'; url: string };

function clearRoute(url: string, support: TvPlaybackSupport): TvPlaybackRoute | null {
  // Without Widevine the clear stream is the only way, and Safari's own
  // player (every browser on iPhone and iPad) keeps its picture in picture
  // and full screen. With Widevine it is a fallback, played by the Shaka
  // player that is already there.
  if (support.nativeHls && !support.widevine) return { kind: 'hls-native', url };
  if (support.mediaSource) return { kind: 'hls-shaka', url };
  return support.nativeHls ? { kind: 'hls-native', url } : null;
}

/**
 * The ways to play a channel on this device, best first; the player moves to
 * the next when one fails. With Widevine: the DASH stream as always, then the
 * clear stream if the channel has one. Without: the clear stream, and DASH
 * only for a channel that needs no licence. Empty when nothing can play here.
 */
export function planTvPlayback(stream: TvStreamUrls, support: TvPlaybackSupport): TvPlaybackRoute[] {
  const dashPlayable = stream.licenseUrl ? support.widevine : support.mediaSource;
  const dash: TvPlaybackRoute | null =
    stream.manifestUrl && dashPlayable ? { kind: 'dash', url: stream.manifestUrl, licenseUrl: stream.licenseUrl } : null;
  const clear = stream.clearUrl ? clearRoute(stream.clearUrl, support) : null;
  const ordered = support.widevine ? [dash, clear] : [clear, dash];
  return ordered.filter((route): route is TvPlaybackRoute => route !== null);
}

// The route to use: the one of the kind already in use for this channel
// (after a fallback), else the first.
export function pickTvPlaybackRoute(routes: readonly TvPlaybackRoute[], preferredKind: TvPlaybackRoute['kind'] | null) {
  return routes.find((route) => route.kind === preferredKind) ?? routes[0] ?? null;
}

// The route after `kind`, for a fallback. Null when there is none.
export function nextTvPlaybackRoute(routes: readonly TvPlaybackRoute[], kind: TvPlaybackRoute['kind'] | null) {
  const index = routes.findIndex((route) => route.kind === kind);
  return index === -1 ? null : (routes[index + 1] ?? null);
}

// Shaka's error codes and categories used below (shaka.util.Error).
const ShakaCategory = { NETWORK: 1, MEDIA: 3, MANIFEST: 4, STREAMING: 5, DRM: 6, PLAYER: 7 } as const;
const ShakaCode = {
  LOAD_INTERRUPTED: 7000,
  OPERATION_ABORTED: 7001,
  NO_VIDEO_ELEMENT: 7002,
  OBJECT_DESTROYED: 7003,
  REQUESTED_KEY_SYSTEM_CONFIG_UNAVAILABLE: 6001,
  FAILED_TO_CREATE_CDM: 6002,
  FAILED_TO_ATTACH_TO_VIDEO: 6003,
  MIN_HDCP_VERSION_NOT_MATCH: 6018,
} as const;

export function buildShakaConfiguration() {
  return {
    // Live DASH manifests often ask for 4-8 s of buffer before the first
    // frame; starting on less is what makes a channel change feel quick.
    manifest: { dash: { ignoreMinBufferTime: true } },
    streaming: {
      rebufferingGoal: 2,
      bufferingGoal: 30,
      bufferBehind: 30,
      retryParameters: { maxAttempts: 4, baseDelay: 300, timeout: 12_000 },
    },
    abr: {
      enabled: true,
      // Open on a good rendition rather than climbing from the worst one.
      defaultBandwidthEstimate: 6_000_000,
      switchInterval: 12,
      bandwidthUpgradeTarget: 0.85,
      bandwidthDowngradeTarget: 0.95,
    },
    drm: {
      retryParameters: { maxAttempts: 4, baseDelay: 300, timeout: 12_000 },
      // Shaka 5 fills an empty Widevine robustness with SW_SECURE_*, which is
      // what broke L1 phones and tablets (error 6001) in the add-on's panel.
      // Empty defaults here and [''] below leave the robustness out of the
      // request, so L1 and L3 devices each negotiate their own level.
      defaultVideoRobustnessForWidevine: '',
      defaultAudioRobustnessForWidevine: '',
    },
  };
}

// Per channel: its licence address, or none for a channel in the clear.
export function buildDrmConfiguration(licenseUrl: string | null) {
  return {
    drm: {
      servers: licenseUrl ? { [WIDEVINE_KEY_SYSTEM]: licenseUrl } : {},
      advanced: licenseUrl
        ? { [WIDEVINE_KEY_SYSTEM]: { videoRobustness: [''], audioRobustness: [''] } }
        : {},
    },
  };
}

export type TvPlaybackProblem =
  // A newer channel change or closing the player cut this one short: not an error.
  | 'interrupted'
  // The browser or device has no usable Widevine: another attempt cannot help.
  | 'drm-unsupported'
  | 'drm'
  | 'network'
  | 'media'
  | 'unknown';

/**
 * A failure of the browser's own player (the <video> element's MediaError
 * code), for a clear stream played natively.
 */
export class TvMediaElementError extends Error {
  constructor(readonly mediaCode: number) {
    super(`The video element failed (MediaError ${mediaCode})`);
    this.name = 'TvMediaElementError';
  }
}

// MediaError codes (HTMLMediaElement.error.code).
const MediaErrorCode = { ABORTED: 1, NETWORK: 2, DECODE: 3, SRC_NOT_SUPPORTED: 4 } as const;

function classifyMediaElementError(error: TvMediaElementError): TvPlaybackProblem {
  if (error.mediaCode === MediaErrorCode.ABORTED) return 'interrupted';
  if (error.mediaCode === MediaErrorCode.NETWORK) return 'network';
  // Safari also says "not supported" for a playlist it could not load.
  if (error.mediaCode === MediaErrorCode.DECODE || error.mediaCode === MediaErrorCode.SRC_NOT_SUPPORTED) return 'media';
  return 'unknown';
}

type ShakaErrorLike = { code?: unknown; category?: unknown; severity?: unknown };

function readShakaError(error: unknown): ShakaErrorLike | null {
  if (!error || typeof error !== 'object') return null;
  // The player's 'error' event carries the error in `detail`.
  const detail = (error as { detail?: unknown }).detail;
  if (detail && typeof detail === 'object' && 'code' in detail) return detail as ShakaErrorLike;
  return 'code' in error ? (error as ShakaErrorLike) : null;
}

export function classifyTvPlaybackError(error: unknown): TvPlaybackProblem {
  if (error instanceof TvMediaElementError) return classifyMediaElementError(error);
  const shakaError = readShakaError(error);
  if (!shakaError) return 'unknown';
  const code = Number(shakaError.code);
  const category = Number(shakaError.category);
  if (
    code === ShakaCode.LOAD_INTERRUPTED ||
    code === ShakaCode.OPERATION_ABORTED ||
    code === ShakaCode.NO_VIDEO_ELEMENT ||
    code === ShakaCode.OBJECT_DESTROYED
  ) {
    return 'interrupted';
  }
  if (
    code === ShakaCode.REQUESTED_KEY_SYSTEM_CONFIG_UNAVAILABLE ||
    code === ShakaCode.FAILED_TO_CREATE_CDM ||
    code === ShakaCode.FAILED_TO_ATTACH_TO_VIDEO ||
    code === ShakaCode.MIN_HDCP_VERSION_NOT_MATCH
  ) {
    return 'drm-unsupported';
  }
  if (category === ShakaCategory.DRM) return 'drm';
  if (category === ShakaCategory.NETWORK) return 'network';
  if (
    category === ShakaCategory.MEDIA ||
    category === ShakaCategory.MANIFEST ||
    category === ShakaCategory.STREAMING
  ) {
    return 'media';
  }
  return 'unknown';
}

// Whether reloading the channel can help.
export function isRecoverableTvProblem(problem: TvPlaybackProblem) {
  return problem !== 'interrupted' && problem !== 'drm-unsupported';
}

// Automatic recovery reloads the channel, at most once every 8 s (as the
// add-on's panel does) and three times in a row before asking the viewer.
export const TV_RECOVERY_DELAY_MS = 1_500;
export const TV_RECOVERY_MIN_INTERVAL_MS = 8_000;
export const TV_RECOVERY_MAX_ATTEMPTS = 3;
// A channel that played this long since the last attempt starts a fresh count.
export const TV_RECOVERY_RESET_MS = 60_000;

export type TvRecoveryState = { attempts: number; lastAttemptAt: number };

export const INITIAL_TV_RECOVERY: TvRecoveryState = { attempts: 0, lastAttemptAt: Number.NEGATIVE_INFINITY };

export type TvRecoveryPlan =
  | { action: 'retry'; delayMs: number; next: TvRecoveryState }
  | { action: 'give-up' };

export function planTvRecovery(state: TvRecoveryState, nowMs: number): TvRecoveryPlan {
  const attempts = nowMs - state.lastAttemptAt > TV_RECOVERY_RESET_MS ? 0 : state.attempts;
  if (attempts >= TV_RECOVERY_MAX_ATTEMPTS) return { action: 'give-up' };
  const throttleLeft = state.lastAttemptAt + TV_RECOVERY_MIN_INTERVAL_MS - nowMs;
  const delayMs = Math.max(TV_RECOVERY_DELAY_MS, Number.isFinite(throttleLeft) ? throttleLeft : 0);
  return { action: 'retry', delayMs, next: { attempts: attempts + 1, lastAttemptAt: nowMs + delayMs } };
}
