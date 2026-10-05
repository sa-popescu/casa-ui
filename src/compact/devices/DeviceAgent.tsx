import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Video } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import {
  DEVICE_CAMERA_OFFER_TYPE,
  DEVICE_LINK_MUSIC_TYPE,
  DEVICE_LIST_TYPE,
  DEVICE_POLL_TYPE,
  DEVICE_REGISTER_TYPE,
  DEVICE_STATE_TYPE,
  parseCameraAnswer,
  parseDeviceCommands,
  parseDeviceInfo,
  parseDeviceList,
  type DeviceCameraState,
  type DeviceCommand,
  type DeviceInfo,
  type DeviceState,
} from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import { publishToast } from '../shell/toastBus';
import { isScreensaverShown, requestScreensaver, subscribeScreensaverShown } from '../tablet/screenBus';
import { askCameraPermission, publishCamera, type CameraPublisher } from './deviceCamera';
import { cleanDeviceName, readDeviceIdentity, storeDeviceIdentity, type DeviceIdentity } from './deviceIdentity';

/**
 * This browser as a Casa UI device (custom_components/casaui/devices.py): once
 * its owner opts in, it registers, keeps one request waiting for commands and
 * plays what its media player in Home Assistant is asked to play, in an
 * <audio> element of its own. Radio on this device and this player never
 * sound together: starting one stops the other.
 */

export type DeviceAgentValue = {
  // False when the integration or the panel file is older than the commands.
  available: boolean;
  enabled: boolean;
  name: string;
  deviceId: string;
  // As Home Assistant knows this device, once registered.
  info: DeviceInfo | null;
  /** Opts in and registers; false when it did not work. */
  enable: () => Promise<boolean>;
  disable: () => void;
  rename: (name: string) => void;
  /** Makes this device a Music Assistant player; its entity id, or null. */
  linkMusic: () => Promise<string | null>;
  /** Sets the volume of a device's media player, 0 to 1. */
  setVolume: (entityId: string, level: number) => void;
  // Whether this device lets its camera be watched from the others.
  cameraAllowed: boolean;
  /** Allows or forbids it; allowing asks the browser first. False when the browser refused. */
  allowCamera: (allowed: boolean) => Promise<boolean>;
};

const DeviceAgentContext = createContext<DeviceAgentValue | null>(null);

// After a failed request: this long, doubled each time, at most RETRY_MAX_MS.
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 30_000;
// A change is told once it settles (a slider moving fires many).
const REPORT_DELAY_MS = 200;
// What played when the page was reloaded (an update, a refresh) is picked up
// again if the reload came within this long. Kept per tab.
// The camera sends while someone watches: whoever watches asks again every
// minute, and without a new request it stops after this long.
const CAMERA_KEEP_MS = 150_000;
const RESUME_KEY = 'casaui.device.resume';
const RESUME_WINDOW_MS = 10 * 60_000;

// The Battery Status API, where the browser has it (Chromium, on https).
type BatteryManager = EventTarget & { level: number; charging: boolean };
type BatteryNavigator = Navigator & { getBattery?: () => Promise<BatteryManager> };
const BATTERY_EVENTS = ['levelchange', 'chargingchange'] as const;

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

// Installed as an app (its own window, no browser bars) or a browser tab. A
// tab shown full screen is still a tab.
const INSTALLED_DISPLAY_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'];

export function isInstalledApp() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return INSTALLED_DISPLAY_MODES.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
}

function markPlaying(playing: boolean) {
  try {
    if (playing) window.sessionStorage.setItem(RESUME_KEY, String(Date.now()));
    else window.sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // Without session storage a reload simply does not resume.
  }
}

// True once per page load, when music played here shortly before it.
function takeResumeMark(): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(RESUME_KEY));
    window.sessionStorage.removeItem(RESUME_KEY);
    return Number.isFinite(at) && at > 0 && Date.now() - at < RESUME_WINDOW_MS;
  } catch {
    return false;
  }
}

// How long a new Music Assistant player may take to show up, checked this often.
const LINK_CHECKS = 12;
const LINK_CHECK_MS = 2_000;

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const errorText = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '');
// An older integration or panel file does not know the command.
const isOutdated = (error: unknown) => /unknown command|not allowed/i.test(errorText(error));
const isUnknownDevice = (error: unknown) => /not registered/i.test(errorText(error));

type DeviceAgentProviderProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  // The route this page shows, said with every request.
  page: string;
  onNavigate: (route: string) => void;
  children: ReactNode;
};

export function DeviceAgentProvider({ connected, callApi, callService, page, onNavigate, children }: DeviceAgentProviderProps) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const [identity, setIdentity] = useState<DeviceIdentity>(() => readDeviceIdentity());
  const [available, setAvailable] = useState(true);
  const [info, setInfo] = useState<DeviceInfo | null>(null);

  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const callServiceRef = useRef(callService);
  callServiceRef.current = callService;
  // Read once, at the first render: whether this page load follows music.
  const resumeRef = useRef<boolean | null>(null);
  if (resumeRef.current === null) resumeRef.current = takeResumeMark();
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const radioRef = useRef(radio);
  radioRef.current = radio;
  const pageRef = useRef(page);
  pageRef.current = page;
  const tRef = useRef(t);
  tRef.current = t;
  const identityRef = useRef(identity);
  identityRef.current = identity;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Whether the media player has something loaded (playing or paused).
  const hasMediaRef = useRef(false);
  const audioAllowedRef = useRef(false);
  const reportTimer = useRef<number | null>(null);
  const batteryRef = useRef<{ level: number | null; charging: boolean | null }>({ level: null, charging: null });
  const cameraRef = useRef<CameraPublisher | null>(null);
  const cameraStateRef = useRef<DeviceCameraState>('off');
  const cameraTimer = useRef<number | null>(null);
  const cameraStarting = useRef(false);
  // Drawn on the screen for as long as the camera sends.
  const [cameraLive, setCameraLive] = useState(false);

  const ask = useCallback(
    (message: Record<string, unknown>) => callApiRef.current(message, { reportError: false, throwOnError: true }),
    [],
  );

  const snapshot = useCallback((): DeviceState => {
    const audio = audioRef.current;
    const loaded = audio !== null && hasMediaRef.current;
    const finite = (value: number) => (Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : null);
    return {
      playback: !loaded ? 'idle' : audio.paused ? 'paused' : 'playing',
      volume: audio ? audio.volume : 1,
      muted: audio ? audio.muted : false,
      position: loaded ? finite(audio.currentTime) : null,
      duration: loaded ? finite(audio.duration) : null,
      audio: audioAllowedRef.current,
      visible: typeof document === 'undefined' || !document.hidden,
      page: pageRef.current.slice(0, 200),
      battery: batteryRef.current.level,
      charging: batteryRef.current.charging,
      screen: typeof document !== 'undefined' && document.hidden ? 'hidden' : isScreensaverShown() ? 'screensaver' : 'on',
      app: isInstalledApp() ? 'installed' : 'browser',
      version: APP_VERSION,
      camera: cameraStateRef.current,
    };
  }, []);

  const report = useCallback(() => {
    if (reportTimer.current !== null) window.clearTimeout(reportTimer.current);
    reportTimer.current = window.setTimeout(() => {
      reportTimer.current = null;
      const current = identityRef.current;
      if (!current.enabled) return;
      void ask({ type: DEVICE_STATE_TYPE, device_id: current.id, state: snapshot() }).catch(() => undefined);
    }, REPORT_DELAY_MS);
  }, [ask, snapshot]);

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio();
    audio.preload = 'auto';
    const ended = () => {
      hasMediaRef.current = false;
      markPlaying(false);
      report();
    };
    audio.addEventListener('playing', () => {
      audioAllowedRef.current = true;
      markPlaying(true);
      report();
    });
    audio.addEventListener('pause', report);
    audio.addEventListener('volumechange', report);
    audio.addEventListener('durationchange', report);
    audio.addEventListener('ended', ended);
    audio.addEventListener('error', ended);
    audioRef.current = audio;
    return audio;
  }, [report]);

  const startAudio = useCallback(
    (audio: HTMLAudioElement) => {
      audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          // The browser wants a tap before a page may make sound.
          audioAllowedRef.current = false;
          publishToast({
            tone: 'info',
            title: tRef.current('devices.tapForSound'),
            dedupeKey: 'device-agent-tap-for-sound',
            group: 'device-agent-sound',
            action: { label: tRef.current('devices.tapForSound.action'), run: () => void audio.play().catch(() => undefined) },
          });
        } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
          hasMediaRef.current = false;
        }
        report();
      });
    },
    [report],
  );

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !hasMediaRef.current) return;
    hasMediaRef.current = false;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    report();
  }, [report]);

  const stopCamera = useCallback(
    (state: DeviceCameraState = 'off') => {
      if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
      cameraTimer.current = null;
      cameraRef.current?.stop();
      cameraRef.current = null;
      cameraStateRef.current = state;
      setCameraLive(false);
      report();
    },
    [report],
  );

  // Asked for by someone who watches. Obeyed only where this device's owner
  // allowed it; every new request keeps the camera on a while longer.
  const startCamera = useCallback(() => {
    const current = identityRef.current;
    if (!current.enabled || !current.camera) return;
    if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
    cameraTimer.current = window.setTimeout(() => stopCamera(), CAMERA_KEEP_MS);
    if (cameraRef.current || cameraStarting.current) return;
    cameraStarting.current = true;
    const exchange = async (offer: string) => {
      const answer = parseCameraAnswer(await ask({ type: DEVICE_CAMERA_OFFER_TYPE, device_id: current.id, sdp: offer }));
      if (!answer) throw new Error('go2rtc gave no answer.');
      return answer;
    };
    publishCamera(exchange, () => stopCamera()).then(
      (publisher) => {
        cameraStarting.current = false;
        // Stopped, or forbidden, while it was starting.
        if (cameraTimer.current === null || !identityRef.current.camera) {
          publisher.stop();
          return;
        }
        cameraRef.current = publisher;
        cameraStateRef.current = 'live';
        setCameraLive(true);
        report();
      },
      (error: unknown) => {
        cameraStarting.current = false;
        const refused = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'NotFoundError');
        stopCamera(refused ? 'blocked' : 'off');
      },
    );
  }, [ask, report, stopCamera]);

  const handle = useCallback(
    (command: DeviceCommand) => {
      switch (command.command) {
        case 'play': {
          // One sound per device: the radio playing here makes room.
          const playing = radioRef.current;
          if (playing && playing.activeTarget?.kind === 'device' && playing.status !== 'idle') playing.stop();
          const audio = ensureAudio();
          hasMediaRef.current = true;
          audio.src = command.url;
          startAudio(audio);
          break;
        }
        case 'pause':
          markPlaying(false);
          audioRef.current?.pause();
          break;
        case 'resume':
          if (audioRef.current && hasMediaRef.current) startAudio(audioRef.current);
          break;
        case 'stop':
          markPlaying(false);
          stopAudio();
          break;
        case 'volume':
          ensureAudio().volume = command.level;
          break;
        case 'mute':
          ensureAudio().muted = command.muted;
          break;
        case 'navigate':
          onNavigateRef.current(command.route);
          break;
        case 'message':
          publishToast({
            tone: 'info',
            title: command.from ? tRef.current('devices.message.from', { name: command.from }) : tRef.current('devices.message.title'),
            message: command.text,
            dedupeKey: `device-agent-message:${Date.now()}`,
          });
          break;
        case 'reload':
          window.location.reload();
          break;
        case 'sleep':
        case 'wake':
          requestScreensaver(command.command);
          break;
        case 'camera_on':
          startCamera();
          break;
        case 'camera_off':
          stopCamera();
          break;
      }
    },
    [ensureAudio, startAudio, startCamera, stopAudio, stopCamera],
  );

  // The radio started on this device: the media player's sound makes room.
  const radioOnDevice = radio?.activeTarget?.kind === 'device' && (radio.status === 'connecting' || radio.status === 'playing');
  useEffect(() => {
    if (radioOnDevice) stopAudio();
  }, [radioOnDevice, stopAudio]);

  // Registers, then keeps one request waiting for commands.
  const { id: deviceId, name, enabled } = identity;
  useEffect(() => {
    if (!enabled || !connected || !available) return undefined;
    let cancelled = false;
    const run = async () => {
      let failures = 0;
      let registered = false;
      while (!cancelled) {
        try {
          if (!registered) {
            const registration = parseDeviceInfo(await ask({ type: DEVICE_REGISTER_TYPE, device_id: deviceId, name }));
            if (cancelled) return;
            if (registration) setInfo(registration);
            registered = true;
            // The page was reloaded while music played here: ask Music
            // Assistant to go on. The request below is already waiting when
            // its "play" arrives.
            if (resumeRef.current && registration?.musicPlayer) {
              resumeRef.current = false;
              const player = registration.musicPlayer;
              void ask({ type: DEVICE_STATE_TYPE, device_id: deviceId, state: snapshot() })
                .then(() => callServiceRef.current('media_player', 'media_play', { entity_id: player }))
                .catch(() => undefined);
            }
          }
          const answer = await ask({ type: DEVICE_POLL_TYPE, device_id: deviceId, state: snapshot() });
          if (cancelled) return;
          failures = 0;
          parseDeviceCommands(answer).forEach(handle);
        } catch (error) {
          if (cancelled) return;
          if (isOutdated(error)) {
            setAvailable(false);
            return;
          }
          if (isUnknownDevice(error)) registered = false;
          failures += 1;
          await sleep(Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1)));
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [ask, available, connected, deviceId, enabled, handle, name, snapshot]);

  // The device stops being one: its sound and its camera end with it.
  const cameraAllowed = identity.camera;
  useEffect(() => {
    if (!enabled) stopAudio();
    if (!enabled || !cameraAllowed) stopCamera();
  }, [cameraAllowed, enabled, stopAudio, stopCamera]);
  useEffect(
    () => () => {
      if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
      cameraRef.current?.stop();
    },
    [],
  );

  useEffect(() => {
    const onVisibility = () => report();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (reportTimer.current !== null) window.clearTimeout(reportTimer.current);
      audioRef.current?.pause();
    };
  }, [report]);

  // The battery, read once and followed, and the screensaver coming and going.
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let battery: BatteryManager | null = null;
    const read = () => {
      if (!battery) return;
      const level = Number.isFinite(battery.level) ? Math.round(battery.level * 100) : null;
      batteryRef.current = { level, charging: typeof battery.charging === 'boolean' ? battery.charging : null };
      report();
    };
    const getBattery = (navigator as BatteryNavigator).getBattery;
    if (typeof getBattery === 'function') {
      getBattery.call(navigator).then(
        (manager) => {
          if (cancelled) return;
          battery = manager;
          BATTERY_EVENTS.forEach((type) => manager.addEventListener(type, read));
          read();
        },
        () => undefined,
      );
    }
    const unsubscribe = subscribeScreensaverShown(report);
    return () => {
      cancelled = true;
      unsubscribe();
      if (battery) BATTERY_EVENTS.forEach((type) => battery?.removeEventListener(type, read));
    };
  }, [enabled, report]);

  const update = useCallback((change: Partial<DeviceIdentity>) => {
    const next = { ...identityRef.current, ...change };
    identityRef.current = next;
    storeDeviceIdentity(next);
    setIdentity(next);
  }, []);

  const enable = useCallback(async () => {
    const current = identityRef.current;
    try {
      const registration = parseDeviceInfo(await ask({ type: DEVICE_REGISTER_TYPE, device_id: current.id, name: current.name }));
      if (registration) setInfo(registration);
    } catch (error) {
      if (isOutdated(error)) setAvailable(false);
      return false;
    }
    update({ enabled: true });
    return true;
  }, [ask, update]);

  const disable = useCallback(() => update({ enabled: false }), [update]);

  const rename = useCallback(
    (value: string) => {
      const next = cleanDeviceName(value);
      if (next && next !== identityRef.current.name) update({ name: next });
    },
    [update],
  );

  const linkMusic = useCallback(async () => {
    const current = identityRef.current;
    let device = parseDeviceInfo(await ask({ type: DEVICE_LINK_MUSIC_TYPE, device_id: current.id }));
    // Music Assistant adds the player, then Home Assistant its entity: a few seconds.
    for (let check = 0; check < LINK_CHECKS && !device?.musicPlayer; check += 1) {
      await sleep(LINK_CHECK_MS);
      const devices = parseDeviceList(await ask({ type: DEVICE_LIST_TYPE }));
      device = devices?.find((entry) => entry.deviceId === current.id) ?? device;
    }
    if (device) setInfo(device);
    return device?.musicPlayer ?? null;
  }, [ask]);

  const setVolume = useCallback((entityId: string, level: number) => {
    void callServiceRef.current('media_player', 'volume_set', { entity_id: entityId, volume_level: Math.min(1, Math.max(0, level)) });
  }, []);

  const allowCamera = useCallback(
    async (allowed: boolean) => {
      if (allowed && !(await askCameraPermission())) return false;
      update({ camera: allowed });
      return true;
    },
    [update],
  );

  const value = useMemo<DeviceAgentValue>(
    () => ({
      available,
      enabled,
      name,
      deviceId,
      info: enabled ? info : null,
      enable,
      disable,
      rename,
      linkMusic,
      setVolume,
      cameraAllowed,
      allowCamera,
    }),
    [allowCamera, available, cameraAllowed, deviceId, disable, enable, enabled, info, linkMusic, name, rename, setVolume],
  );
  return (
    <DeviceAgentContext.Provider value={value}>
      {children}
      {/* Whoever is in the room sees that the camera sends, over every page,
          the screensaver and the baby monitor included. */}
      {cameraLive && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="status"
              data-testid="device-camera-live"
              className="pointer-events-none fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+12px)] z-1100 flex -translate-x-1/2 items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-lg"
            >
              <Video size={16} aria-hidden="true" />
              {t('devices.camera.live')}
            </div>,
            document.body,
          )
        : null}
    </DeviceAgentContext.Provider>
  );
}

/** This browser as a device, or null where no agent runs (a page drawn on its own). */
export function useDeviceAgent() {
  return useContext(DeviceAgentContext);
}
