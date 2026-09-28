// The baby monitor is one specific camera in this installation, played the
// same way as the Lovelace `bebe-camera` page so both behave identically.
//
// The stream is the named go2rtc stream "bebe", defined in /config/go2rtc.yaml
// on the Home Assistant host. The Lovelace page uses the same name, so go2rtc
// keeps a single RTSP connection to the Tapo camera whichever screen watches.
// Neither dashboard carries the camera password: only go2rtc.yaml does.

export const BABY_MONITOR_STREAM_NAME = 'bebe';

// bebe-live-card options, identical to the Lovelace bebe-camera view. See the
// header of /config/www/bebe-live-card.js for what each one does.
export const BABY_MONITOR_WATCHDOG = {
  refreshMinutes: 60,
  stallSeconds: 6,
  reloadAfterSeconds: 180,
  detachedMinutes: 30,
} as const;

export type LiveCameraStreamConfig = {
  url: string;
  mode: string;
  audio: boolean;
  muted: boolean;
  autoplay: boolean;
  ui: boolean;
  force_audio: boolean;
};

export type BebeLiveCardConfig = {
  type: 'custom:bebe-live-card';
  height: string;
  refresh_minutes: number;
  stall_seconds: number;
  reload_after_seconds: number;
  detached_minutes: number;
  camera: LiveCameraStreamConfig;
};

// webrtc-camera options: WebRTC on the home network, MSE through the tunnel,
// sound on, and the player's own controls (volume, full screen) visible.
export function buildLiveCameraStreamConfig(streamName: string): LiveCameraStreamConfig {
  return {
    url: streamName,
    mode: 'webrtc,mse',
    audio: true,
    muted: false,
    autoplay: true,
    ui: true,
    force_audio: true,
  };
}

export function buildBebeLiveCardConfig(streamName: string): BebeLiveCardConfig {
  return {
    type: 'custom:bebe-live-card',
    // Fill the host element; the page decides how big that is.
    height: '100%',
    refresh_minutes: BABY_MONITOR_WATCHDOG.refreshMinutes,
    stall_seconds: BABY_MONITOR_WATCHDOG.stallSeconds,
    reload_after_seconds: BABY_MONITOR_WATCHDOG.reloadAfterSeconds,
    detached_minutes: BABY_MONITOR_WATCHDOG.detachedMinutes,
    camera: buildLiveCameraStreamConfig(streamName),
  };
}
