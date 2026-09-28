// Loads the live camera player from Home Assistant into this document.
//
// The dashboard runs in a same-origin iframe, so the custom elements Lovelace
// registers in the parent page do not exist here. The player is imported from
// the same files Lovelace uses, which keeps the baby monitor on the exact code
// the wall tablets already run:
//   - webrtc-camera: served by the WebRTC Camera integration;
//   - bebe-live-card: the leak-free watchdog wrapper kept in /config/www.

export const WEBRTC_CAMERA_TAG = 'webrtc-camera';
export const BEBE_LIVE_CARD_TAG = 'bebe-live-card';
export const WEBRTC_CAMERA_MODULE_URL = '/webrtc/webrtc-camera.js';
export const BEBE_LIVE_CARD_MODULE_URL = '/local/bebe-live-card.js';

const DEFINITION_TIMEOUT_MS = 5000;

export type LiveCameraPlayerTag = typeof BEBE_LIVE_CARD_TAG | typeof WEBRTC_CAMERA_TAG;
export type ModuleImporter = (url: string) => Promise<unknown>;

const importFromHomeAssistant: ModuleImporter = (url) => import(/* @vite-ignore */ url);

function waitForDefinition(tagName: string, timeoutMs: number) {
  return new Promise<boolean>((resolve) => {
    const timeoutId = globalThis.setTimeout(() => resolve(false), timeoutMs);
    customElements.whenDefined(tagName).then(
      () => {
        globalThis.clearTimeout(timeoutId);
        resolve(true);
      },
      () => {
        globalThis.clearTimeout(timeoutId);
        resolve(false);
      },
    );
  });
}

async function ensureCustomElement(tagName: string, url: string, importer: ModuleImporter) {
  // Importing twice would make the module call customElements.define again,
  // which throws for a name that is already taken.
  if (customElements.get(tagName)) {
    return true;
  }
  try {
    await importer(url);
  } catch (error) {
    console.warn(`Casa UI: could not load ${url} for <${tagName}>.`, error);
    return false;
  }
  return waitForDefinition(tagName, DEFINITION_TIMEOUT_MS);
}

let cachedPlayer: Promise<LiveCameraPlayerTag | null> | null = null;

// Resolves to the best player available: bebe-live-card when both files load,
// plain webrtc-camera when only the integration is there, null when neither.
// Only a successful load is cached, so a transient failure is retried on the
// next mount rather than remembered for the rest of the session.
export function loadLiveCameraPlayer(importer: ModuleImporter = importFromHomeAssistant) {
  if (cachedPlayer) {
    return cachedPlayer;
  }
  const attempt = (async (): Promise<LiveCameraPlayerTag | null> => {
    const hasWebrtcCamera = await ensureCustomElement(WEBRTC_CAMERA_TAG, WEBRTC_CAMERA_MODULE_URL, importer);
    if (!hasWebrtcCamera) {
      return null;
    }
    const hasBebeLiveCard = await ensureCustomElement(BEBE_LIVE_CARD_TAG, BEBE_LIVE_CARD_MODULE_URL, importer);
    return hasBebeLiveCard ? BEBE_LIVE_CARD_TAG : WEBRTC_CAMERA_TAG;
  })();
  cachedPlayer = attempt;
  attempt.then(
    (player) => {
      if (player === null) {
        cachedPlayer = null;
      }
    },
    () => {
      cachedPlayer = null;
    },
  );
  return attempt;
}

export function resetLiveCameraPlayerCacheForTests() {
  cachedPlayer = null;
}
