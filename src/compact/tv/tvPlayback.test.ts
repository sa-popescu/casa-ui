import { describe, expect, it } from 'vitest';
import type { TvStreamUrls } from './tvModel';
import {
  buildDrmConfiguration,
  buildShakaConfiguration,
  classifyTvPlaybackError,
  INITIAL_TV_RECOVERY,
  isRecoverableTvProblem,
  nextTvPlaybackRoute,
  pickTvPlaybackRoute,
  planTvPlayback,
  planTvRecovery,
  TV_RECOVERY_DELAY_MS,
  TV_RECOVERY_MAX_ATTEMPTS,
  TV_RECOVERY_MIN_INTERVAL_MS,
  TV_RECOVERY_RESET_MS,
  TvMediaElementError,
  WIDEVINE_KEY_SYSTEM,
  type TvPlaybackSupport,
} from './tvPlayback';

const MPD = 'https://ha.example.test/api/casaui/tv/S/mpd/digi24';
const LICENCE = 'https://ha.example.test/api/casaui/tv/S/drm/digi24';
const CLEAR = 'https://ha.example.test/api/casaui/tv/M/hls/digi24/index.m3u8';
const PROTECTED: TvStreamUrls = { manifestUrl: MPD, licenseUrl: LICENCE, clearUrl: null };
const WITH_CLEAR: TvStreamUrls = { manifestUrl: MPD, licenseUrl: LICENCE, clearUrl: CLEAR };
// Digi's link service failed; the clear stream is all there is.
const CLEAR_ONLY: TvStreamUrls = { manifestUrl: null, licenseUrl: null, clearUrl: CLEAR };
const UNENCRYPTED_DASH: TvStreamUrls = { manifestUrl: MPD, licenseUrl: null, clearUrl: null };

const CHROME: TvPlaybackSupport = { widevine: true, nativeHls: false, mediaSource: true };
const ANDROID_CHROME: TvPlaybackSupport = { widevine: true, nativeHls: true, mediaSource: true };
const IPHONE: TvPlaybackSupport = { widevine: false, nativeHls: true, mediaSource: true };
const OLD_IPHONE: TvPlaybackSupport = { widevine: false, nativeHls: true, mediaSource: false };
const FIREFOX_WITHOUT_DRM: TvPlaybackSupport = { widevine: false, nativeHls: false, mediaSource: true };
const NOTHING: TvPlaybackSupport = { widevine: false, nativeHls: false, mediaSource: false };

const kinds = (stream: TvStreamUrls, support: TvPlaybackSupport) => planTvPlayback(stream, support).map((route) => route.kind);

describe('which way a channel plays', () => {
  it('keeps DASH with its licence first where Widevine works, the clear stream as the fallback', () => {
    expect(planTvPlayback(WITH_CLEAR, CHROME)).toEqual([
      { kind: 'dash', url: MPD, licenseUrl: LICENCE },
      { kind: 'hls-shaka', url: CLEAR },
    ]);
    // The fallback stays with Shaka, which is already playing.
    expect(kinds(WITH_CLEAR, ANDROID_CHROME)).toEqual(['dash', 'hls-shaka']);
    expect(kinds(PROTECTED, CHROME)).toEqual(['dash']);
    expect(kinds(CLEAR_ONLY, CHROME)).toEqual(['hls-shaka']);
  });

  it('plays the clear stream in the browser’s own player on iPhone and iPad', () => {
    expect(planTvPlayback(WITH_CLEAR, IPHONE)).toEqual([{ kind: 'hls-native', url: CLEAR }]);
    expect(kinds(WITH_CLEAR, OLD_IPHONE)).toEqual(['hls-native']);
    expect(kinds(PROTECTED, IPHONE)).toEqual([]);
    // DASH without a licence needs no Widevine, only Media Source Extensions.
    expect(kinds(UNENCRYPTED_DASH, IPHONE)).toEqual(['dash']);
    expect(kinds(UNENCRYPTED_DASH, OLD_IPHONE)).toEqual([]);
  });

  it('plays the clear stream through Shaka where the browser has no HLS player of its own', () => {
    expect(kinds(WITH_CLEAR, FIREFOX_WITHOUT_DRM)).toEqual(['hls-shaka']);
    expect(kinds(PROTECTED, FIREFOX_WITHOUT_DRM)).toEqual([]);
    expect(kinds(WITH_CLEAR, NOTHING)).toEqual([]);
  });

  it('keeps to the way in use after a fallback, and knows the next one', () => {
    const routes = planTvPlayback(WITH_CLEAR, CHROME);
    expect(pickTvPlaybackRoute(routes, null)?.kind).toBe('dash');
    expect(pickTvPlaybackRoute(routes, 'hls-shaka')?.kind).toBe('hls-shaka');
    // A kind this plan does not have: back to the first.
    expect(pickTvPlaybackRoute(routes, 'hls-native')?.kind).toBe('dash');
    expect(pickTvPlaybackRoute([], null)).toBeNull();
    expect(nextTvPlaybackRoute(routes, 'dash')?.kind).toBe('hls-shaka');
    expect(nextTvPlaybackRoute(routes, 'hls-shaka')).toBeNull();
    expect(nextTvPlaybackRoute(routes, null)).toBeNull();
  });
});

describe('Shaka configuration', () => {
  it('lets every Widevine device choose its own security level', () => {
    const base = buildShakaConfiguration();
    expect(base.drm.defaultVideoRobustnessForWidevine).toBe('');
    expect(base.drm.defaultAudioRobustnessForWidevine).toBe('');
    expect(base.streaming.retryParameters).toEqual({ maxAttempts: 4, baseDelay: 300, timeout: 12_000 });
    expect(base.manifest.dash.ignoreMinBufferTime).toBe(true);

    const drm = buildDrmConfiguration('https://tv.example.test/drm/digi24');
    expect(drm.drm.servers).toEqual({ [WIDEVINE_KEY_SYSTEM]: 'https://tv.example.test/drm/digi24' });
    expect(drm.drm.advanced).toEqual({ [WIDEVINE_KEY_SYSTEM]: { videoRobustness: [''], audioRobustness: [''] } });
  });

  it('asks no licence for a channel in the clear', () => {
    expect(buildDrmConfiguration(null)).toEqual({ drm: { servers: {}, advanced: {} } });
  });
});

describe('playback errors', () => {
  it('tells apart what another attempt can fix', () => {
    const event = (detail: object) => ({ type: 'error', detail });
    expect(classifyTvPlaybackError(event({ code: 7000, category: 7, severity: 2 }))).toBe('interrupted');
    expect(classifyTvPlaybackError({ code: 7003, category: 7 })).toBe('interrupted');
    expect(classifyTvPlaybackError(event({ code: 6001, category: 6, severity: 2 }))).toBe('drm-unsupported');
    expect(classifyTvPlaybackError({ code: 6007, category: 6 })).toBe('drm');
    expect(classifyTvPlaybackError({ code: 1001, category: 1 })).toBe('network');
    expect(classifyTvPlaybackError({ code: 3016, category: 3 })).toBe('media');
    expect(classifyTvPlaybackError({ code: 4000, category: 4 })).toBe('media');
    expect(classifyTvPlaybackError(new Error('boom'))).toBe('unknown');
    expect(classifyTvPlaybackError(null)).toBe('unknown');

    // The browser's own player (clear HLS on iPhone): MediaError codes.
    expect(classifyTvPlaybackError(new TvMediaElementError(1))).toBe('interrupted');
    expect(classifyTvPlaybackError(new TvMediaElementError(2))).toBe('network');
    expect(classifyTvPlaybackError(new TvMediaElementError(3))).toBe('media');
    expect(classifyTvPlaybackError(new TvMediaElementError(4))).toBe('media');
    expect(classifyTvPlaybackError(new TvMediaElementError(0))).toBe('unknown');

    expect(isRecoverableTvProblem('network')).toBe(true);
    expect(isRecoverableTvProblem('drm')).toBe(true);
    expect(isRecoverableTvProblem('drm-unsupported')).toBe(false);
    expect(isRecoverableTvProblem('interrupted')).toBe(false);
  });
});

describe('automatic recovery', () => {
  it('reloads soon after a first failure', () => {
    const plan = planTvRecovery(INITIAL_TV_RECOVERY, 100_000);
    expect(plan).toEqual({
      action: 'retry',
      delayMs: TV_RECOVERY_DELAY_MS,
      next: { attempts: 1, lastAttemptAt: 100_000 + TV_RECOVERY_DELAY_MS },
    });
  });

  it('waits out the throttle between attempts', () => {
    const first = planTvRecovery(INITIAL_TV_RECOVERY, 100_000);
    if (first.action !== 'retry') throw new Error('expected a retry');
    const failedAgainAt = first.next.lastAttemptAt + 2_000;
    const second = planTvRecovery(first.next, failedAgainAt);
    expect(second).toMatchObject({ action: 'retry', delayMs: TV_RECOVERY_MIN_INTERVAL_MS - 2_000 });
  });

  it('asks the viewer after three attempts in a row', () => {
    let state = INITIAL_TV_RECOVERY;
    let now = 0;
    for (let attempt = 0; attempt < TV_RECOVERY_MAX_ATTEMPTS; attempt += 1) {
      const plan = planTvRecovery(state, now);
      if (plan.action !== 'retry') throw new Error('expected a retry');
      state = plan.next;
      now = state.lastAttemptAt + 1_000;
    }
    expect(planTvRecovery(state, now)).toEqual({ action: 'give-up' });
  });

  it('starts counting again after a channel played for a while', () => {
    const state = { attempts: TV_RECOVERY_MAX_ATTEMPTS, lastAttemptAt: 0 };
    expect(planTvRecovery(state, TV_RECOVERY_RESET_MS + 1)).toMatchObject({ action: 'retry', next: { attempts: 1 } });
  });
});
