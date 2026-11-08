import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import {
  DEVICE_BASE_STATE_KEYS,
  DEVICE_CAMERA_OFFER_TYPE,
  DEVICE_LINK_MUSIC_TYPE,
  DEVICE_LIST_TYPE,
  DEVICE_NOTE_TYPE,
  DEVICE_POLL_TYPE,
  DEVICE_REGISTER_TYPE,
  DEVICE_SEEN_TYPE,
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
import {
  RECOVERY_CHECK_MS,
  decideRecovery,
  markRecoveryNoted,
  noteRecoveryReload,
  pendingRecoveryNote,
  probeHomeAssistant,
  readRecoveryRecord,
  reloadWholeApp,
} from './connectionRecovery';
import { askCameraPermission, publishCamera, type CameraPublisher } from './deviceCamera';
import { cleanDeviceName, readDeviceIdentity, storeDeviceIdentity, type DeviceIdentity } from './deviceIdentity';
import { endBlackScreen, isBlackScreenShown, setBlackScreen, setBlackScreenTouchLocked, subscribeBlackScreen } from './blackScreen';
import { DeviceOverlays, type ShownMessage } from './DeviceOverlays';
import { playMessageChime } from './messageChime';

/**
 * This browser as a Casa UI device (custom_components/casaui/devices.py): once
 * its owner opts in, it registers, keeps one request waiting for commands and
 * plays what its media player in Home Assistant is asked to play, in an
 * <audio> element of its own. Radio on this device and this player never
 * sound together: starting one stops the other. What another device asks of
 * its screen (black, a dark layer, no touches for a while, a message that
 * stays) is drawn over every page by DeviceOverlays.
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
  setMuted: (entityId: string, muted: boolean) => void;
  /** Pauses, resumes or stops what a device's media player plays. */
  controlPlayback: (entityId: string, action: 'media_play' | 'media_pause' | 'media_stop') => void;
  // Whether this device lets its camera be watched from the others.
  cameraAllowed: boolean;
  /** Allows or forbids it; allowing asks the browser first. False when the browser refused. */
  allowCamera: (allowed: boolean) => Promise<boolean>;
  // Whether this device says on its screen that its camera sends.
  cameraNotice: boolean;
  setCameraNotice: (shown: boolean) => void;
  // Whether the page reloads itself after losing Home Assistant (connectionRecovery.ts).
  recovery: boolean;
  setRecovery: (on: boolean) => void;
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
// Messages on the screen at once: the newest few.
const MAX_SHOWN_MESSAGES = 3;
// How long a message stays, unless it was sent to stay until closed.
const MESSAGE_SHOWN_MS = 12_000;
// What counts for the browser as someone being there, after which a page may
// make sound: a finger lifted, a mouse button, a key.
const RETRY_SOUND_EVENTS = ['pointerup', 'keydown'] as const;
// Someone uses the screen: no reload under their finger.
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;
// The page came back: shown again, back online, restored from the cache.
const WAKE_WINDOW_EVENTS = ['online', 'pageshow'] as const;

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
// A wait the page can cut short when it wakes up, so it asks again at once.
function wakeableSleep(ms: number, wakeRef: { current: (() => void) | null }) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(done, ms);
    function done() {
      window.clearTimeout(timer);
      if (wakeRef.current === done) wakeRef.current = null;
      resolve();
    }
    wakeRef.current = done;
  });
}
const errorText = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '');
// An older integration or panel file does not know the command.
const isOutdated = (error: unknown) => /unknown command|not allowed/i.test(errorText(error));
const isUnknownDevice = (error: unknown) => /not registered/i.test(errorText(error));
// What a parent page that was not reloaded since an update still lets through.
const BASE_STATE_KEYS: readonly string[] = DEVICE_BASE_STATE_KEYS;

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
  // Set below, once `rename` exists; read when a command arrives.
  const renameRef = useRef<(name: string) => void>(() => undefined);
  // Likewise for the recovery switch, asked for from another device.
  const recoveryRef = useRef<(on: boolean) => void>(() => undefined);
  const radioRef = useRef(radio);
  radioRef.current = radio;
  const pageRef = useRef(page);
  pageRef.current = page;
  const tRef = useRef(t);
  tRef.current = t;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  // When Home Assistant last answered this device, when the page last woke
  // up and when someone last used it: what the recovery decides on.
  const lastContactRef = useRef(Date.now());
  const resumedAtRef = useRef(Date.now());
  const lastInputAtRef = useRef(0);
  // Ends the poll loop's wait early, once the page is back.
  const wakeRef = useRef<(() => void) | null>(null);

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
  // What another device asked of this screen. The refs are what is reported.
  const [dim, setDim] = useState(0);
  const dimRef = useRef(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const lockedRef = useRef(false);
  const lockTimer = useRef<number | null>(null);
  const [messages, setMessages] = useState<ShownMessage[]>([]);
  const messageSequence = useRef(0);
  // The timers that take a message away again, by message id.
  const messageTimers = useRef(new Map<number, number>());
  // Base mode: the parent page is older than this app (the page inside it was
  // reloaded after an update, the parent was not) and refuses a state with a
  // key it does not know, so the device says only what that page knows. Kept
  // for this page load and never stored: a reloaded parent takes everything.
  const baseModeRef = useRef(false);

  const ask = useCallback(
    (message: Record<string, unknown>) => callApiRef.current(message, { reportError: false, throwOnError: true }),
    [],
  );

  const snapshot = useCallback((): Partial<DeviceState> => {
    const audio = audioRef.current;
    const loaded = audio !== null && hasMediaRef.current;
    const finite = (value: number) => (Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : null);
    const state: DeviceState = {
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
      screen:
        typeof document !== 'undefined' && document.hidden
          ? 'hidden'
          : isBlackScreenShown()
            ? 'black'
            : isScreensaverShown()
              ? 'screensaver'
              : 'on',
      app: isInstalledApp() ? 'installed' : 'browser',
      version: APP_VERSION,
      camera: cameraStateRef.current,
      dim: dimRef.current,
      locked: lockedRef.current,
      recovery: identityRef.current.recovery,
    };
    if (!baseModeRef.current) return state;
    return Object.fromEntries(Object.entries(state).filter(([key]) => BASE_STATE_KEYS.includes(key)));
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
          // Any touch or key will do, also the one that wakes the screensaver
          // or closes the baby monitor: both cover the notice below.
          const retry = () => {
            RETRY_SOUND_EVENTS.forEach((type) => window.removeEventListener(type, retry, { capture: true }));
            if (hasMediaRef.current && audio.paused) void audio.play().catch(() => undefined);
          };
          RETRY_SOUND_EVENTS.forEach((type) => window.addEventListener(type, retry, { capture: true }));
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

  // The black screen is shared with this device's own button (blackScreen.ts);
  // whoever turns it on or off, the change is reported.
  // Asked for from afar it ends at the first tap; ended from afar, the
  // camera's black screen mode ends with it.
  const showBlack = useCallback((shown: boolean) => (shown ? setBlackScreen(true) : endBlackScreen()), []);
  useEffect(() => subscribeBlackScreen(report), [report]);

  const applyDim = useCallback(
    (level: number) => {
      dimRef.current = level;
      setDim(level);
      report();
    },
    [report],
  );

  const unlockTouch = useCallback(() => {
    if (lockTimer.current !== null) window.clearTimeout(lockTimer.current);
    lockTimer.current = null;
    lockedRef.current = false;
    setBlackScreenTouchLocked(false);
    setLockedUntil(null);
    report();
  }, [report]);

  // Touches are ignored for a while and always come back by themselves, so a
  // device can never be left locked by a mistake made somewhere else.
  const lockTouch = useCallback(
    (seconds: number) => {
      if (lockTimer.current !== null) window.clearTimeout(lockTimer.current);
      lockTimer.current = window.setTimeout(unlockTouch, seconds * 1000);
      lockedRef.current = true;
      setBlackScreenTouchLocked(true);
      setLockedUntil(Date.now() + seconds * 1000);
      report();
    },
    [report, unlockTouch],
  );

  const closeMessage = useCallback((id: number) => {
    window.clearTimeout(messageTimers.current.get(id));
    messageTimers.current.delete(id);
    setMessages((current) => current.filter((message) => message.id !== id));
  }, []);

  const clearMessages = useCallback(() => {
    messageTimers.current.forEach((timer) => window.clearTimeout(timer));
    messageTimers.current.clear();
    setMessages([]);
  }, []);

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
          // A page asked for by name is meant to be seen.
          showBlack(false);
          onNavigateRef.current(command.route);
          break;
        case 'message': {
          // Drawn over every page (DeviceOverlays), not as a toast: the toasts
          // sit under the baby monitor and the screensaver, where a message
          // sent to a wall tablet was never seen.
          messageSequence.current += 1;
          const id = messageSequence.current;
          setMessages((current) =>
            [...current, { id, text: command.text, from: command.from, receipt: command.id }].slice(-MAX_SHOWN_MESSAGES),
          );
          // Silent where the browser does not let the page make sound yet.
          if (command.chime) void playMessageChime();
          // Sent to stay, it waits to be closed; otherwise it goes by itself.
          if (!command.keep) messageTimers.current.set(id, window.setTimeout(() => closeMessage(id), MESSAGE_SHOWN_MS));
          break;
        }
        case 'reload':
          // The whole app, the Home Assistant page around the panel included:
          // a parent that kept an old bridge or a stuck connection is what a
          // reload asked from afar usually has to cure.
          reloadWholeApp();
          break;
        case 'sleep':
        case 'wake':
          // Either way the black screen ends: for the screensaver, or the page.
          showBlack(false);
          requestScreensaver(command.command);
          break;
        case 'black':
          showBlack(true);
          break;
        case 'dim':
          applyDim(command.level);
          break;
        case 'lock':
          lockTouch(command.seconds);
          break;
        case 'unlock':
          unlockTouch();
          break;
        case 'rename':
          // Kept here as the device's own name; the next registration tells
          // Home Assistant.
          renameRef.current(command.name);
          break;
        case 'camera_on':
          startCamera();
          break;
        case 'camera_off':
          stopCamera();
          break;
        case 'recovery':
          // Kept here like the switch under This device; the next report says it.
          recoveryRef.current(command.enabled);
          report();
          break;
      }
    },
    [applyDim, closeMessage, ensureAudio, lockTouch, report, showBlack, startAudio, startCamera, stopAudio, stopCamera, unlockTouch],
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
    // Says how this device is, then asks Music Assistant to play on it again.
    const resume = (player: string) => {
      void ask({ type: DEVICE_STATE_TYPE, device_id: deviceId, state: snapshot() })
        .then(() => callServiceRef.current('media_player', 'media_play', { entity_id: player }))
        .catch(() => undefined);
    };
    const run = async () => {
      let failures = 0;
      let registered = false;
      while (!cancelled) {
        // The player asked to go on just before this poll, if any.
        let resuming: string | null = null;
        try {
          if (!registered) {
            const registration = parseDeviceInfo(await ask({ type: DEVICE_REGISTER_TYPE, device_id: deviceId, name }));
            if (cancelled) return;
            lastContactRef.current = Date.now();
            if (registration) setInfo(registration);
            registered = true;
            // Back after reloading itself: the connection log says so.
            const offlineSeconds = pendingRecoveryNote(Date.now());
            if (offlineSeconds !== null) {
              void ask({ type: DEVICE_NOTE_TYPE, device_id: deviceId, event: 'recovered', offline_seconds: offlineSeconds })
                // An older integration or parent does not know the note: told once either way.
                .then(() => markRecoveryNoted(), (error: unknown) => {
                  if (isOutdated(error)) markRecoveryNoted();
                });
            }
            // The page was reloaded while music played here: ask Music
            // Assistant to go on. The request below is already waiting when
            // its "play" arrives.
            if (resumeRef.current && registration?.musicPlayer) {
              resumeRef.current = false;
              resuming = registration.musicPlayer;
              resume(resuming);
            }
          }
          const answer = await ask({ type: DEVICE_POLL_TYPE, device_id: deviceId, state: snapshot() });
          if (cancelled) return;
          lastContactRef.current = Date.now();
          failures = 0;
          parseDeviceCommands(answer).forEach(handle);
        } catch (error) {
          if (cancelled) return;
          if (isOutdated(error)) {
            // The registration went through, so it is the state the parent
            // page refuses: ask again at once with the keys it knows. Refused
            // again, or a refused registration, and this is no device here.
            if (registered && !baseModeRef.current) {
              baseModeRef.current = true;
              // The state sent ahead of the music was refused as well, so the
              // music was never asked for: both go again.
              if (resuming) resume(resuming);
              continue;
            }
            setAvailable(false);
            return;
          }
          if (isUnknownDevice(error)) registered = false;
          failures += 1;
          await wakeableSleep(Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1)), wakeRef);
        }
      }
    };
    void run();
    // Ends a retry wait at once, so a stopped loop does not linger.
    const endWait = () => wakeRef.current?.();
    return () => {
      cancelled = true;
      endWait();
    };
  }, [ask, available, connected, deviceId, enabled, handle, name, snapshot]);

  // The page woke up: the poll loop asks again at once instead of finishing
  // its wait, and the recovery gives the connection a moment to come back.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      resumedAtRef.current = Date.now();
      wakeRef.current?.();
    };
    const used = () => {
      lastInputAtRef.current = Date.now();
    };
    document.addEventListener('visibilitychange', wake);
    // Chromium's Page Lifecycle: the page was frozen and runs again.
    document.addEventListener('resume', wake);
    WAKE_WINDOW_EVENTS.forEach((type) => window.addEventListener(type, wake));
    INPUT_EVENTS.forEach((type) => window.addEventListener(type, used, { capture: true, passive: true }));
    return () => {
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('resume', wake);
      WAKE_WINDOW_EVENTS.forEach((type) => window.removeEventListener(type, wake));
      INPUT_EVENTS.forEach((type) => window.removeEventListener(type, used, { capture: true }));
    };
  }, []);

  // In-page recovery (connectionRecovery.ts): a device that has not heard
  // from Home Assistant for two minutes reloads itself, but only once the
  // server answers again, and a few times per half hour at most.
  const recoveryOn = identity.recovery;
  useEffect(() => {
    if (!enabled || !available || !recoveryOn) return undefined;
    let probing = false;
    let cancelled = false;
    const check = () => {
      if (probing) return;
      const now = Date.now();
      const decision = decideRecovery({
        now,
        enabled: true,
        lastContactAt: lastContactRef.current,
        resumedAt: resumedAtRef.current,
        lastInputAt: lastInputAtRef.current,
        reloads: readRecoveryRecord().reloads,
      });
      if (decision !== 'probe') return;
      probing = true;
      const contactBefore = lastContactRef.current;
      void probeHomeAssistant().then((answers) => {
        probing = false;
        // Reconnected while the server was asked: nothing to cure.
        if (cancelled || !answers || lastContactRef.current !== contactBefore) return;
        const at = Date.now();
        if (!noteRecoveryReload(at, at - contactBefore)) return;
        console.warn('[CasaUI:device] no answer from Home Assistant for too long; reloading', {
          offlineSeconds: Math.round((at - contactBefore) / 1000),
        });
        reloadWholeApp();
      });
    };
    const timer = window.setInterval(check, RECOVERY_CHECK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [available, enabled, recoveryOn]);

  // The device stops being one: its sound and its camera end with it.
  const cameraAllowed = identity.camera;
  useEffect(() => {
    if (!enabled) stopAudio();
    if (!enabled || !cameraAllowed) stopCamera();
  }, [cameraAllowed, enabled, stopAudio, stopCamera]);
  useEffect(
    () => () => {
      if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
      if (lockTimer.current !== null) window.clearTimeout(lockTimer.current);
      messageTimers.current.forEach((timer) => window.clearTimeout(timer));
      cameraRef.current?.stop();
    },
    [],
  );
  // No longer a device: nothing asked from afar stays on its screen. Only when
  // it stops being one: a page that loads as no device keeps the black screen
  // it was left with (blackScreen.ts), which this device itself asked for.
  const wasEnabledRef = useRef(enabled);
  useEffect(() => {
    const wasEnabled = wasEnabledRef.current;
    wasEnabledRef.current = enabled;
    if (enabled) return;
    if (wasEnabled) showBlack(false);
    applyDim(0);
    unlockTouch();
    clearMessages();
  }, [applyDim, clearMessages, enabled, showBlack, unlockTouch]);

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
      lastContactRef.current = Date.now();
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
  renameRef.current = rename;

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

  const setMuted = useCallback((entityId: string, muted: boolean) => {
    void callServiceRef.current('media_player', 'volume_mute', { entity_id: entityId, is_volume_muted: muted });
  }, []);

  const controlPlayback = useCallback((entityId: string, action: 'media_play' | 'media_pause' | 'media_stop') => {
    void callServiceRef.current('media_player', action, { entity_id: entityId });
  }, []);

  const cameraNotice = identity.cameraNotice;
  const setCameraNotice = useCallback((shown: boolean) => update({ cameraNotice: shown }), [update]);
  const setRecovery = useCallback((on: boolean) => update({ recovery: on }), [update]);
  recoveryRef.current = setRecovery;

  // Someone tapped "Seen": the message goes and its sender is told.
  const seeMessage = useCallback(
    (id: number, receipt: string) => {
      closeMessage(id);
      void ask({ type: DEVICE_SEEN_TYPE, device_id: identityRef.current.id, message_id: receipt }).catch(() => undefined);
    },
    [ask, closeMessage],
  );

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
      setMuted,
      controlPlayback,
      cameraAllowed,
      allowCamera,
      cameraNotice,
      setCameraNotice,
      recovery: recoveryOn,
      setRecovery,
    }),
    [
      allowCamera, available, cameraAllowed, cameraNotice, controlPlayback, deviceId, disable, enable, enabled, info,
      linkMusic, name, recoveryOn, rename, setCameraNotice, setMuted, setRecovery, setVolume,
    ],
  );
  return (
    <DeviceAgentContext.Provider value={value}>
      {children}
      <DeviceOverlays
        cameraNotice={cameraLive && cameraNotice}
        dim={dim}
        lockedUntil={lockedUntil}
        messages={messages}
        onCloseMessage={closeMessage}
        onSeenMessage={seeMessage}
      />
    </DeviceAgentContext.Provider>
  );
}

/** This browser as a device, or null where no agent runs (a page drawn on its own). */
export function useDeviceAgent() {
  return useContext(DeviceAgentContext);
}
