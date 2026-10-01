import { afterEach, describe, expect, it, vi } from 'vitest';
import { at } from '../../test/must';
import {
  canPlayNativeHls,
  detectTvDeviceSupport,
  forgetTvDeviceSupport,
  hasMediaSource,
  isAppleMobile,
  probeWidevine,
  WIDEVINE_PROBE_CONFIGURATION,
  WIDEVINE_PROBE_TIMEOUT_MS,
} from './tvDeviceSupport';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPAD_AS_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'requestMediaKeySystemAccess');
  forgetTvDeviceSupport();
});

describe('Widevine', () => {
  it('asks for Widevine the way the player does, with an empty robustness', async () => {
    const request = vi.fn(async () => ({}) as MediaKeySystemAccess);
    await expect(probeWidevine({ requestMediaKeySystemAccess: request })).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith('com.widevine.alpha', WIDEVINE_PROBE_CONFIGURATION);
    const configuration = at(WIDEVINE_PROBE_CONFIGURATION, 0);
    expect(configuration.initDataTypes).toEqual(['cenc']);
    expect(configuration.videoCapabilities?.every((capability) => capability.robustness === '')).toBe(true);
    expect(configuration.audioCapabilities?.every((capability) => capability.robustness === '')).toBe(true);
  });

  it('says no on WebKit, which refuses it, and where EME is missing', async () => {
    const refused = vi.fn(async () => {
      throw new DOMException('Unsupported keySystem or supportedConfigurations.', 'NotSupportedError');
    });
    await expect(probeWidevine({ requestMediaKeySystemAccess: refused })).resolves.toBe(false);
    await expect(probeWidevine(undefined)).resolves.toBe(false);
    await expect(probeWidevine({} as Navigator)).resolves.toBe(false);
    // Some browsers throw at once, e.g. outside a secure context.
    const throwing = vi.fn(() => {
      throw new TypeError('not allowed');
    });
    await expect(probeWidevine({ requestMediaKeySystemAccess: throwing })).resolves.toBe(false);
  });

  it('carries on as before when the browser keeps the answer waiting', async () => {
    vi.useFakeTimers();
    const waiting = vi.fn(() => new Promise<MediaKeySystemAccess>(() => undefined));
    const answer = probeWidevine({ requestMediaKeySystemAccess: waiting });
    await vi.advanceTimersByTimeAsync(WIDEVINE_PROBE_TIMEOUT_MS);
    await expect(answer).resolves.toBe(true);
  });
});

describe('what else the browser has', () => {
  it('tells whether the video element plays HLS itself', () => {
    const documentWith = (answer: string) =>
      ({ createElement: () => ({ canPlayType: (type: string) => (type === 'application/vnd.apple.mpegurl' ? answer : '') }) }) as unknown as Document;
    expect(canPlayNativeHls(documentWith('maybe'))).toBe(true);
    expect(canPlayNativeHls(documentWith('probably'))).toBe(true);
    expect(canPlayNativeHls(documentWith(''))).toBe(false);
    expect(canPlayNativeHls(undefined)).toBe(false);
  });

  it('finds Media Source Extensions, managed ones included', () => {
    expect(hasMediaSource({ MediaSource: class {} })).toBe(true);
    expect(hasMediaSource({ ManagedMediaSource: class {} })).toBe(true);
    expect(hasMediaSource({})).toBe(false);
    expect(hasMediaSource(undefined)).toBe(false);
  });

  it('recognises iPhone and iPad, also an iPad asking for desktop sites', () => {
    expect(isAppleMobile({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: IPAD_AS_MAC, maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: IPAD_AS_MAC, maxTouchPoints: 0 })).toBe(false);
    expect(isAppleMobile({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(false);
  });
});

describe('the answer for this page', () => {
  it('is asked once and kept', async () => {
    const request = vi.fn(async () => {
      throw new DOMException('Unsupported', 'NotSupportedError');
    });
    Object.defineProperty(navigator, 'requestMediaKeySystemAccess', { configurable: true, value: request });
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) =>
      type === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
    );
    const [first, second] = await Promise.all([detectTvDeviceSupport(), detectTvDeviceSupport()]);
    expect(first).toBe(second);
    expect(await detectTvDeviceSupport()).toBe(first);
    expect(first).toMatchObject({ widevine: false, nativeHls: true });
    expect(request).toHaveBeenCalledTimes(1);

    forgetTvDeviceSupport();
    await detectTvDeviceSupport();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
