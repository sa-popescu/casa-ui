import { describe, expect, it } from 'vitest';
import {
  buildDrmConfiguration,
  buildShakaConfiguration,
  classifyTvPlaybackError,
  INITIAL_TV_RECOVERY,
  isRecoverableTvProblem,
  planTvRecovery,
  TV_RECOVERY_DELAY_MS,
  TV_RECOVERY_MAX_ATTEMPTS,
  TV_RECOVERY_MIN_INTERVAL_MS,
  TV_RECOVERY_RESET_MS,
  WIDEVINE_KEY_SYSTEM,
} from './tvPlayback';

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
