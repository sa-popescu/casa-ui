// Whether this installation has a baby monitor to show.
//
// The monitor has no setting of its own: it plays the named go2rtc stream
// `bebe` (BABY_MONITOR_STREAM_NAME) with the player files Home Assistant
// serves. The stream list is not reachable from the dashboard, so the files
// stand in for "set up": webrtc-camera comes with the WebRTC Camera
// integration, and bebe-live-card.js is the baby monitor's own card in
// /config/www. Both are public static files, so a HEAD request tells whether
// they exist without running them.

import {
  BEBE_LIVE_CARD_MODULE_URL,
  BEBE_LIVE_CARD_TAG,
  WEBRTC_CAMERA_MODULE_URL,
  WEBRTC_CAMERA_TAG,
} from './liveCameraRuntime';

export type ScriptPresence = 'present' | 'missing' | 'unknown';
export type ScriptProbe = (url: string) => Promise<ScriptPresence>;

export const BABY_MONITOR_AVAILABILITY_STORAGE_KEY = 'casaui.babyMonitor.available.v1';

type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'headers'>>;

export function createScriptProbe(fetchImpl: FetchLike): ScriptProbe {
  return async (url) => {
    try {
      let response = await fetchImpl(url, { method: 'HEAD', credentials: 'same-origin' });
      if (response.status === 405) {
        response = await fetchImpl(url, { method: 'GET', credentials: 'same-origin' });
      }
      if (response.ok) {
        // A single-page fallback answers any path with HTML; that is not a player.
        const type = response.headers.get('content-type') ?? '';
        return /javascript|ecmascript/i.test(type) ? 'present' : 'missing';
      }
      return response.status === 404 || response.status === 410 ? 'missing' : 'unknown';
    } catch {
      // Offline or a network error says nothing about the files.
      return 'unknown';
    }
  };
}

// true when both files are there, false when either is known to be missing,
// null when it could not be told (the caller keeps what it knew before).
export async function detectBabyMonitor(probe: ScriptProbe): Promise<boolean | null> {
  if (typeof customElements !== 'undefined' && customElements.get(BEBE_LIVE_CARD_TAG) && customElements.get(WEBRTC_CAMERA_TAG)) {
    return true;
  }
  const [player, card] = await Promise.all([probe(WEBRTC_CAMERA_MODULE_URL), probe(BEBE_LIVE_CARD_MODULE_URL)]);
  if (player === 'present' && card === 'present') return true;
  if (player === 'missing' || card === 'missing') return false;
  return null;
}

export function readStoredBabyMonitorAvailability(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY) === 'yes';
  } catch {
    return false;
  }
}

export function storeBabyMonitorAvailability(storage: Pick<Storage, 'setItem'> | undefined, available: boolean) {
  try {
    storage?.setItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY, available ? 'yes' : 'no');
  } catch {
    // Storage blocked: the check simply runs again next time.
  }
}
