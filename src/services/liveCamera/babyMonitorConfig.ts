// The baby monitor is one camera, played the same way as a Lovelace view
// that uses bebe-live-card, so both behave identically.
//
// The stream is the named go2rtc stream "bebe", defined in /config/go2rtc.yaml
// on the Home Assistant host. A Lovelace view that uses the same name shares
// go2rtc's single RTSP connection to the camera, whichever screen watches.
// Casa UI never carries the camera password: only go2rtc.yaml does.

export const BABY_MONITOR_STREAM_NAME = 'bebe';

// bebe-live-card options, the same a Lovelace view would use. See the header
// of /config/www/bebe-live-card.js for what each one does.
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
