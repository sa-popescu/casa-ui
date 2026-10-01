import { HA_PANEL_WEBRTC_SIGNALING_PATH } from '../../hooks/useHaPanelBridgeConnection';

// The part of the panel bridge the live camera player needs.
export type LiveCameraBridge = {
  hassUrl: string;
  isConnected: () => boolean;
  callApi: <TResponse = unknown>(
    message: Record<string, unknown>,
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<TResponse | null>;
  callService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
};

// What webrtc-camera and bebe-live-card read from `hass`. Lovelace hands them
// the full frontend object; inside this iframe they get this adapter instead,
// which routes everything through the validated panel bridge.
export type LiveCameraHass = {
  callWS: (message: Record<string, unknown>) => Promise<{ path: string }>;
  hassUrl: (path?: string) => string;
  callService: (domain: string, service: string, serviceData?: Record<string, unknown>) => Promise<boolean>;
  readonly states: Record<string, unknown>;
  readonly connection: { connected: boolean };
};

// `getBridge` is read on every call, so the adapter can be created once and
// still see the current connection and the latest bridge functions.
export function createLiveCameraHass(getBridge: () => LiveCameraBridge): LiveCameraHass {
  return {
    async callWS(message) {
      // The player only ever asks for the signed signaling socket. Anything
      // else is refused here, before it reaches the bridge.
      if (message?.type !== 'auth/sign_path' || message.path !== HA_PANEL_WEBRTC_SIGNALING_PATH) {
        throw new Error(`Casa UI: the live camera may not call ${String(message?.type)}.`);
      }
      const result = await getBridge().callApi<{ path?: unknown }>(
        { type: 'auth/sign_path', path: HA_PANEL_WEBRTC_SIGNALING_PATH },
        { reportError: false, throwOnError: true },
      );
      if (!result || typeof result.path !== 'string' || !result.path.startsWith(HA_PANEL_WEBRTC_SIGNALING_PATH)) {
        throw new Error('Casa UI: Home Assistant did not sign the camera socket.');
      }
      return { path: result.path };
    },
    // Same contract as the frontend's hass.hassUrl: an absolute URL on the
    // Home Assistant origin. webrtc-camera turns it into ws:// or wss://.
    hassUrl(path = '') {
      return new URL(path, getBridge().hassUrl).toString();
    },
    callService(domain, service, serviceData = {}) {
      return getBridge().callService(domain, service, serviceData);
    },
    // No state-driven shortcuts are configured on the camera, so the player
    // never needs entity states.
    get states() {
      return {};
    },
    // bebe-live-card checks this before its last-resort page reload, so a
    // reload is never attempted while Home Assistant is unreachable.
    get connection() {
      return { connected: getBridge().isConnected() };
    },
  };
}
