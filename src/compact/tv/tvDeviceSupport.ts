import { useEffect, useState } from 'react';
import { WIDEVINE_KEY_SYSTEM, type TvPlaybackSupport } from './tvPlayback';

/**
 * What this browser can play, asked once per page load and kept:
 * - Widevine, which every Digi channel needs except the few with an official
 *   clear stream. Every browser on iPhone and iPad is WebKit, which has
 *   FairPlay only, so there only the clear channels play;
 * - HLS in the <video> element itself (Safari, every browser on iPhone and
 *   iPad), and Media Source Extensions (Shaka).
 * Nothing here decrypts anything: a device without Widevine simply gets the
 * channels that need none.
 */

export type TvDeviceSupport = TvPlaybackSupport & {
  // iPhone or iPad: the page names them when it explains what plays here.
  appleMobile: boolean;
};

/**
 * The question Shaka asks Widevine for a Digi channel: CENC init data, H.264
 * and AAC in MP4, and an empty robustness (see buildDrmConfiguration), which
 * lets L1 and L3 devices each answer with their own level.
 */
export const WIDEVINE_PROBE_CONFIGURATION: MediaKeySystemConfiguration[] = [
  {
    initDataTypes: ['cenc'],
    videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"', robustness: '' }],
    audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: '' }],
    distinctiveIdentifier: 'optional',
    persistentState: 'optional',
    sessionTypes: ['temporary'],
  },
];

// A browser still installing its Widevine module may keep the answer waiting.
// After this long the page carries on as it did before this check existed:
// it tries DASH, and the player says so if Widevine is missing after all.
export const WIDEVINE_PROBE_TIMEOUT_MS = 4_000;

const NATIVE_HLS_TYPE = 'application/vnd.apple.mpegurl';

type ProbeNavigator = Pick<Navigator, 'requestMediaKeySystemAccess'>;

export async function probeWidevine(
  nav: ProbeNavigator | undefined = typeof navigator === 'undefined' ? undefined : navigator,
  timeoutMs = WIDEVINE_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  // Missing on older iPhones and on pages served over plain http, where no
  // browser offers Widevine either.
  if (typeof nav?.requestMediaKeySystemAccess !== 'function') return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const access = nav.requestMediaKeySystemAccess(WIDEVINE_KEY_SYSTEM, WIDEVINE_PROBE_CONFIGURATION).then(
      () => true,
      () => false,
    );
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), timeoutMs);
    });
    return await Promise.race([access, late]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function canPlayNativeHls(doc: Document | undefined = typeof document === 'undefined' ? undefined : document) {
  try {
    const video = doc?.createElement('video');
    return Boolean(video && typeof video.canPlayType === 'function' && video.canPlayType(NATIVE_HLS_TYPE) !== '');
  } catch {
    return false;
  }
}

export function hasMediaSource(scope: object | undefined = typeof window === 'undefined' ? undefined : window) {
  // ManagedMediaSource: iPhone since iOS 17.1.
  return Boolean(scope && ('MediaSource' in scope || 'ManagedMediaSource' in scope));
}

export function isAppleMobile(
  nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> | undefined = typeof navigator === 'undefined' ? undefined : navigator,
) {
  const agent = nav?.userAgent ?? '';
  if (/\b(iPhone|iPad|iPod)\b/.test(agent)) return true;
  // iPadOS asks for desktop sites as a Mac, but a Mac has no touch screen.
  return /\bMacintosh\b/.test(agent) && (nav?.maxTouchPoints ?? 0) > 1;
}

let pending: Promise<TvDeviceSupport> | null = null;
let known: TvDeviceSupport | null = null;

// The answer for this page load: asked the first time, then kept.
export function detectTvDeviceSupport(): Promise<TvDeviceSupport> {
  pending ??= probeWidevine().then((widevine) => {
    known = { widevine, nativeHls: canPlayNativeHls(), mediaSource: hasMediaSource(), appleMobile: isAppleMobile() };
    return known;
  });
  return pending;
}

// Tests start each case without a kept answer.
export function forgetTvDeviceSupport() {
  pending = null;
  known = null;
}

// The answer, or null while the browser is still being asked.
export function useTvDeviceSupport(): TvDeviceSupport | null {
  const [support, setSupport] = useState<TvDeviceSupport | null>(known);
  useEffect(() => {
    if (support) return undefined;
    let active = true;
    void detectTvDeviceSupport().then((answer) => {
      if (active) setSupport(answer);
    });
    return () => {
      active = false;
    };
  }, [support]);
  return support;
}
