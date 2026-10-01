import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { getSafeStorage, safeGetItem, safeSetItem } from '../../services/safeStorage';
import type { HaEntityStateMap } from '../../types/ha';
import {
  clampVolume,
  listRadioPlayers,
  parseLogosPending,
  parseRadioStations,
  parseRecentStations,
  parseStoredVolume,
  playerVolume,
  pushRecentStation,
  radioStreamPath,
  recentStationsFrom,
  reconnectDelay,
  roundVolume,
  silentWavBytes,
  sleepFadeLevel,
  stationLabel,
  withFavorite,
  type RadioPlayer,
  type RadioStation,
  type RadioTarget,
} from './radioModel';

export type RadioStatus = 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'paused' | 'error';
// Why playback stopped, shown in words by the UI.
export type RadioErrorKind = 'station' | 'player' | 'list';
// Something that did not work, said for a few seconds.
export type RadioNotice = 'favoriteFailed';
export type RadioSleepTimer = { minutes: number; endsAt: number };

export type RadioContextValue = {
  stations: RadioStation[];
  stationsStatus: 'idle' | 'loading' | 'ready' | 'error';
  loadStations: () => void;
  players: RadioPlayer[];
  canPlayOnDevice: boolean;
  selectedTarget: RadioTarget;
  selectTarget: (target: RadioTarget) => void;
  station: RadioStation | null;
  activeTarget: RadioTarget | null;
  status: RadioStatus;
  errorKind: RadioErrorKind | null;
  // What the volume slider shows: this device's volume or the player's. Null
  // when there is nothing to set (iOS ignores a page's volume; some players
  // take none).
  volume: number | null;
  // Starts the station on the given target (the chosen one by default);
  // false when it cannot play there.
  play: (station: RadioStation, target?: RadioTarget) => boolean;
  // The station that failed, again, where it failed.
  retry: () => void;
  // This device, after a pause from the lock screen or a headset.
  resume: () => void;
  stop: () => void;
  // While the slider moves only this device follows; `final` (let go)
  // remembers this device's level or sends the player its new one.
  setVolume: (volume: number, options?: { final?: boolean }) => void;
  // Last played on this device, most recent first.
  recent: RadioStation[];
  toggleFavorite: (station: RadioStation) => void;
  notice: RadioNotice | null;
  sleepTimer: RadioSleepTimer | null;
  setSleepTimer: (minutes: number | null) => void;
};

type ApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean },
) => Promise<TResponse | null>;

type RadioPlayerProviderProps = {
  connected: boolean;
  callApi: ApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  states: HaEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HaArea[];
  // The panel bridge can sign the relay path (protocol 5).
  supportsRadioStream: boolean;
  children: ReactNode;
};

const TARGET_STORAGE_KEY = 'casaui.radio.target.v1';
const VOLUME_STORAGE_KEY = 'casaui.radio.volume.v1';
const RECENT_STORAGE_KEY = 'casaui.radio.recent.v1';
// A stream that has not played after this many tries is not coming.
const MAX_FIRST_CONNECT_ATTEMPTS = 3;
// No sound for this long while "waiting" means the stream is stuck.
const STALL_TIMEOUT_MS = 12_000;
// This long without a hiccup and the next drop starts again from the quick retries.
const STABLE_PLAYBACK_MS = 30_000;
// A Music Assistant player that is not playing by now did not take the station.
const PLAYER_START_TIMEOUT_MS = 25_000;
// Asking again for logos still being fetched: every few seconds, a few times.
const LOGO_REFRESH_MS = 5_000;
const MAX_LOGO_REFRESHES = 6;
// A station list that never arrived is asked for again by itself (after 1,
// 2, 5 and 10 s); after that the Retry button is left to the user.
const MAX_LIST_RETRIES = 4;
const NOTICE_MS = 5_000;
// How often the sleep timer looks at the clock, and how often a fading
// player is sent a lower volume (each step is a service call).
const SLEEP_TICK_MS = 500;
const PLAYER_FADE_STEP_MS = 5_000;

const RadioContext = createContext<RadioContextValue | null>(null);

function readStoredTarget(): RadioTarget {
  try {
    const raw = window.localStorage.getItem(TARGET_STORAGE_KEY);
    if (raw && raw.startsWith('media_player.')) return { kind: 'player', entityId: raw };
  } catch {
    // Storage blocked: this device plays by default.
  }
  return { kind: 'device' };
}

function storeTarget(target: RadioTarget) {
  try {
    window.localStorage.setItem(TARGET_STORAGE_KEY, target.kind === 'player' ? target.entityId : 'device');
  } catch {
    // Remembering the choice is a convenience only.
  }
}

function readStoredVolume() {
  return parseStoredVolume(safeGetItem(getSafeStorage(), VOLUME_STORAGE_KEY)) ?? 1;
}

// iOS keeps a page's audio at full volume (the buttons on the side set it)
// and reads back 1 whatever is set, so a slider there would do nothing.
function detectAdjustableVolume() {
  if (typeof Audio === 'undefined') return false;
  try {
    const probe = new Audio();
    probe.volume = 0.5;
    return Math.abs(probe.volume - 0.5) < 0.01;
  } catch {
    return false;
  }
}

const hasMediaSession = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator;

/**
 * Radio for the whole app: one <audio> element that outlives page changes,
 * reconnects by itself when a stream drops, and shows on the lock screen;
 * or a Music Assistant player that is sent the station and watched. Also the
 * sleep timer, which fades out and stops either of them.
 */
export function RadioPlayerProvider({
  connected,
  callApi,
  callService,
  states,
  entityRegistry,
  deviceRegistry,
  areas,
  supportsRadioStream,
  children,
}: RadioPlayerProviderProps) {
  const { locale } = useI18n();
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [stationsStatus, setStationsStatus] = useState<RadioContextValue['stationsStatus']>('idle');
  const [selectedTarget, setSelectedTarget] = useState<RadioTarget>(() => readStoredTarget());
  const [station, setStation] = useState<RadioStation | null>(null);
  const [activeTarget, setActiveTarget] = useState<RadioTarget | null>(null);
  const [status, setStatus] = useState<RadioStatus>('idle');
  const [errorKind, setErrorKind] = useState<RadioErrorKind | null>(null);
  const [deviceVolume, setDeviceVolume] = useState(() => readStoredVolume());
  const [deviceVolumeAdjustable] = useState(() => detectAdjustableVolume());
  const [recentUris, setRecentUris] = useState<string[]>(() =>
    parseRecentStations(safeGetItem(getSafeStorage(), RECENT_STORAGE_KEY)),
  );
  const [notice, setNotice] = useState<RadioNotice | null>(null);
  const [sleepTimer, setSleepTimerState] = useState<RadioSleepTimer | null>(null);

  // Mirrors for handlers that outlive a render: timers, the lock screen.
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const callServiceRef = useRef(callService);
  callServiceRef.current = callService;
  const statesRef = useRef(states);
  statesRef.current = states;
  const stationRef = useRef(station);
  stationRef.current = station;
  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;
  const stationsStatusRef = useRef(stationsStatus);
  stationsStatusRef.current = stationsStatus;
  const deviceVolumeRef = useRef(deviceVolume);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Bumped by every connect and stop, so late answers of an older attempt
  // (a signature, a failed play) are ignored.
  const generationRef = useRef(0);
  // The same for stations sent to a Music Assistant player.
  const playerAttemptRef = useRef(0);
  // A failed attempt is reported by both the play() promise and the error
  // event; it must count once.
  const failedGenerationRef = useRef(-1);
  const sessionRef = useRef<{ uri: string; attempt: number; hasPlayed: boolean } | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const stableTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  // The sleep timer's fade: this device's share of its volume, and for a
  // player the volume it had, given back once it has stopped.
  const fadeLevelRef = useRef(1);
  const playerFadeRef = useRef<{ entityId: string; base: number; lastStepAt: number } | null>(null);
  const silentUrlRef = useRef<string | null>(null);
  const silentUrl = () => {
    if (!silentUrlRef.current) {
      silentUrlRef.current = URL.createObjectURL(new Blob([silentWavBytes()], { type: 'audio/wav' }));
    }
    return silentUrlRef.current;
  };
  const isSilence = (audio: HTMLAudioElement) => !audio.src || audio.src === silentUrlRef.current;
  const applyDeviceVolume = () => {
    if (audioRef.current) audioRef.current.volume = clampVolume(deviceVolumeRef.current * fadeLevelRef.current);
  };

  const areaNames = useMemo(() => new Map(areas.map((area) => [area.area_id, area.name])), [areas]);
  const players = useMemo(
    () => listRadioPlayers(states, entityRegistry, deviceRegistry, areaNames, locale),
    [areaNames, deviceRegistry, entityRegistry, locale, states],
  );
  const canPlayOnDevice = supportsRadioStream && typeof Audio !== 'undefined';

  const clearTimer = (ref: { current: number | null }) => {
    if (ref.current !== null) {
      window.clearTimeout(ref.current);
      ref.current = null;
    }
  };

  const clearAllTimers = useCallback(() => {
    clearTimer(retryTimerRef);
    clearTimer(stallTimerRef);
    clearTimer(stableTimerRef);
  }, []);

  const showNotice = useCallback((next: RadioNotice) => {
    setNotice(next);
    clearTimer(noticeTimerRef);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, NOTICE_MS);
  }, []);

  // ── Station list ────────────────────────────────────────────────────────

  // Home Assistant fetches logos in the background the first time; while it
  // does, the list is asked for again a few times so they appear by themselves.
  const logoRefreshesRef = useRef(0);
  const logoTimerRef = useRef<number | null>(null);
  const listRetriesRef = useRef(0);
  const listRetryTimerRef = useRef<number | null>(null);
  const fetchStationsRef = useRef<(manual: boolean) => void>(() => undefined);
  // `manual`: asked for by the user or the page, so it shows as loading and
  // starts the automatic retries afresh. The retries themselves stay quiet.
  const fetchStations = useCallback(
    (manual: boolean) => {
      if (!connected) return;
      if (manual) {
        listRetriesRef.current = 0;
        clearTimer(listRetryTimerRef);
        setStationsStatus((current) => (current === 'ready' ? current : 'loading'));
      }
      void callApiRef.current<unknown>({ type: 'casaui/radio/stations' }, { reportError: false })
        .catch(() => null)
        .then((result) => {
          if (result === null) {
            setStationsStatus((current) => (current === 'ready' ? current : 'error'));
            // Only a list that never arrived is retried; a failed logo
            // refresh keeps the list it has.
            if (stationsStatusRef.current !== 'ready' && listRetriesRef.current < MAX_LIST_RETRIES) {
              const delay = reconnectDelay(listRetriesRef.current);
              listRetriesRef.current += 1;
              clearTimer(listRetryTimerRef);
              listRetryTimerRef.current = window.setTimeout(() => {
                listRetryTimerRef.current = null;
                fetchStationsRef.current(false);
              }, delay);
            }
            return;
          }
          listRetriesRef.current = 0;
          setStations(parseRadioStations(result));
          setStationsStatus('ready');
          if (parseLogosPending(result) > 0 && logoRefreshesRef.current < MAX_LOGO_REFRESHES) {
            logoRefreshesRef.current += 1;
            clearTimer(logoTimerRef);
            logoTimerRef.current = window.setTimeout(() => {
              logoTimerRef.current = null;
              fetchStationsRef.current(false);
            }, LOGO_REFRESH_MS);
          }
        });
    },
    [connected],
  );
  fetchStationsRef.current = fetchStations;
  const loadStations = useCallback(() => fetchStations(true), [fetchStations]);

  // Home Assistant back after the list failed: ask again straight away.
  useEffect(() => {
    if (connected && stationsStatusRef.current === 'error') fetchStations(true);
  }, [connected, fetchStations]);

  useEffect(
    () => () => {
      clearTimer(logoTimerRef);
      clearTimer(listRetryTimerRef);
      clearTimer(noticeTimerRef);
    },
    [],
  );

  // ── This device ─────────────────────────────────────────────────────────

  const connectRef = useRef<(isRetry: boolean) => void>(() => undefined);

  const handleFailure = useCallback(
    (generation: number) => {
      const session = sessionRef.current;
      if (!session || generation !== generationRef.current || failedGenerationRef.current === generation) return;
      failedGenerationRef.current = generation;
      clearTimer(stallTimerRef);
      clearTimer(stableTimerRef);
      if (!session.hasPlayed && session.attempt + 1 >= MAX_FIRST_CONNECT_ATTEMPTS) {
        generationRef.current += 1;
        audioRef.current?.pause();
        setStatus('error');
        setErrorKind('station');
        // The lock screen's play button then tries the station again.
        if (hasMediaSession()) navigator.mediaSession.playbackState = 'paused';
        return;
      }
      session.attempt += 1;
      // Until the station has played once, a retry is still connecting.
      setStatus(session.hasPlayed ? 'reconnecting' : 'connecting');
      clearTimer(retryTimerRef);
      retryTimerRef.current = window.setTimeout(() => connectRef.current(true), reconnectDelay(session.attempt - 1));
    },
    [],
  );

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio();
    audio.preload = 'none';
    audio.setAttribute('playsinline', '');
    audio.volume = clampVolume(deviceVolumeRef.current * fadeLevelRef.current);
    const current = () => generationRef.current;
    audio.addEventListener('playing', () => {
      const session = sessionRef.current;
      if (!session || isSilence(audio)) return;
      session.hasPlayed = true;
      clearTimer(stallTimerRef);
      setStatus('playing');
      setErrorKind(null);
      clearTimer(stableTimerRef);
      stableTimerRef.current = window.setTimeout(() => {
        if (sessionRef.current) sessionRef.current.attempt = 0;
      }, STABLE_PLAYBACK_MS);
    });
    audio.addEventListener('timeupdate', () => clearTimer(stallTimerRef));
    const watchStall = () => {
      if (!sessionRef.current || stallTimerRef.current !== null) return;
      const generation = current();
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        handleFailure(generation);
      }, STALL_TIMEOUT_MS);
    };
    audio.addEventListener('waiting', watchStall);
    audio.addEventListener('stalled', watchStall);
    const fail = () => {
      if (isSilence(audio)) return;
      handleFailure(current());
    };
    audio.addEventListener('error', fail);
    // A live stream never ends on purpose.
    audio.addEventListener('ended', fail);
    audioRef.current = audio;
    return audio;
  }, [handleFailure]);

  const connectDevice = useCallback(
    (isRetry: boolean) => {
      const session = sessionRef.current;
      if (!session) return;
      const generation = ++generationRef.current;
      const audio = ensureAudio();
      setStatus(isRetry && session.hasPlayed ? 'reconnecting' : 'connecting');
      void callApiRef.current<{ path?: unknown }>(
        { type: 'auth/sign_path', path: radioStreamPath(session.uri) },
        { reportError: false },
      ).then((signed) => {
        if (generation !== generationRef.current) return;
        if (!signed || typeof signed.path !== 'string') {
          handleFailure(generation);
          return;
        }
        audio.src = signed.path;
        audio.play().catch(() => handleFailure(generation));
      });
    },
    [ensureAudio, handleFailure],
  );
  connectRef.current = connectDevice;

  // Must run inside the user's tap or a lock screen button: a moment of
  // silence unlocks the element on iOS, so the real stream may start after
  // the signature comes back.
  const startDevice = useCallback(
    (next: RadioStation) => {
      const audio = ensureAudio();
      audio.src = silentUrl();
      audio.play().catch(() => undefined);
      sessionRef.current = { uri: next.uri, attempt: 0, hasPlayed: false };
      connectDevice(false);
      if (hasMediaSession()) {
        if (typeof MediaMetadata !== 'undefined') {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: stationLabel(next),
            artist: 'Radio',
            artwork: next.logo ? [{ src: next.logo, sizes: '96x96', type: 'image/webp' }] : [],
          });
        }
        navigator.mediaSession.playbackState = 'playing';
      }
    },
    [connectDevice, ensureAudio],
  );

  const stopDevice = useCallback(() => {
    generationRef.current += 1;
    sessionRef.current = null;
    clearAllTimers();
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (hasMediaSession()) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  }, [clearAllTimers]);

  // A live station cannot really pause: resume takes the stream up afresh
  // (and lets the paused one go). The element keeps its stream meanwhile, so
  // the lock screen keeps the station and its play button.
  const pause = useCallback(() => {
    if (activeTargetRef.current?.kind !== 'device' || !stationRef.current) return;
    generationRef.current += 1;
    sessionRef.current = null;
    clearAllTimers();
    audioRef.current?.pause();
    setStatus('paused');
    setErrorKind(null);
    if (hasMediaSession()) navigator.mediaSession.playbackState = 'paused';
  }, [clearAllTimers]);

  const resume = useCallback(() => {
    const current = stationRef.current;
    if (!current || activeTargetRef.current?.kind !== 'device') return;
    setErrorKind(null);
    startDevice(current);
  }, [startDevice]);

  // ── Sleep timer ─────────────────────────────────────────────────────────

  // Ends the timer and gives back what its fade lowered; a player's volume
  // only after `after` (its stop), so the station does not come back loud.
  const endSleep = useCallback((after: Promise<unknown> = Promise.resolve()) => {
    setSleepTimerState(null);
    fadeLevelRef.current = 1;
    applyDeviceVolume();
    const playerFade = playerFadeRef.current;
    playerFadeRef.current = null;
    if (playerFade) {
      void after.then(() =>
        callServiceRef.current('media_player', 'volume_set', {
          entity_id: playerFade.entityId,
          volume_level: playerFade.base,
        }),
      );
    }
  }, []);

  const fadeTo = (level: number) => {
    const target = activeTargetRef.current;
    if (target?.kind === 'device') {
      fadeLevelRef.current = level;
      applyDeviceVolume();
      return;
    }
    if (target?.kind !== 'player') return;
    let playerFade = playerFadeRef.current;
    if (!playerFade || playerFade.entityId !== target.entityId) {
      if (playerFade) {
        void callServiceRef.current('media_player', 'volume_set', {
          entity_id: playerFade.entityId,
          volume_level: playerFade.base,
        });
      }
      const base = playerVolume(statesRef.current[target.entityId]?.rawAttributes);
      // A player that does not say how loud it is simply stops at the end.
      if (base === null) {
        playerFadeRef.current = null;
        return;
      }
      playerFade = { entityId: target.entityId, base: roundVolume(base), lastStepAt: 0 };
      playerFadeRef.current = playerFade;
    }
    const now = Date.now();
    if (now - playerFade.lastStepAt < PLAYER_FADE_STEP_MS) return;
    playerFade.lastStepAt = now;
    void callServiceRef.current('media_player', 'volume_set', {
      entity_id: target.entityId,
      volume_level: roundVolume(playerFade.base * level),
    });
  };
  const fadeToRef = useRef(fadeTo);
  fadeToRef.current = fadeTo;

  // ── Shared ──────────────────────────────────────────────────────────────

  const stop = useCallback(() => {
    const target = activeTargetRef.current;
    playerAttemptRef.current += 1;
    const stopped =
      target?.kind === 'player'
        ? callServiceRef.current('media_player', 'media_stop', { entity_id: target.entityId })
        : Promise.resolve(true);
    stopDevice();
    setStation(null);
    setActiveTarget(null);
    setStatus('idle');
    setErrorKind(null);
    endSleep(stopped);
  }, [endSleep, stopDevice]);

  const startOn = useCallback(
    (next: RadioStation, target: RadioTarget) => {
      const previous = activeTargetRef.current;
      // One radio at a time: what played before stops, wherever it was.
      if (previous?.kind === 'player' && (target.kind !== 'player' || target.entityId !== previous.entityId)) {
        void callServiceRef.current('media_player', 'media_stop', { entity_id: previous.entityId });
      }
      stopDevice();
      setStation(next);
      setActiveTarget(target);
      setErrorKind(null);

      if (target.kind === 'player') {
        const attempt = ++playerAttemptRef.current;
        setStatus('connecting');
        void callServiceRef.current('music_assistant', 'play_media', {
          entity_id: target.entityId,
          media_id: next.uri,
          media_type: 'radio',
        }).then((accepted) => {
          if (!accepted && attempt === playerAttemptRef.current) {
            setStatus('error');
            setErrorKind('player');
          }
        });
        return;
      }
      startDevice(next);
    },
    [startDevice, stopDevice],
  );

  const play = useCallback(
    (next: RadioStation, requested?: RadioTarget) => {
      const target = requested ?? selectedTarget;
      if (target.kind === 'device' && !canPlayOnDevice) return false;
      startOn(next, target);
      return true;
    },
    [canPlayOnDevice, selectedTarget, startOn],
  );

  const retry = useCallback(() => {
    const current = stationRef.current;
    const target = activeTargetRef.current;
    if (current && target) startOn(current, target);
  }, [startOn]);

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      // A new time, or none: whatever a running fade lowered comes back first.
      endSleep();
      if (minutes !== null && minutes > 0) setSleepTimerState({ minutes, endsAt: Date.now() + minutes * 60_000 });
    },
    [endSleep],
  );

  const stopRef = useRef(stop);
  stopRef.current = stop;
  const sleepEndsAt = sleepTimer?.endsAt ?? null;
  useEffect(() => {
    if (sleepEndsAt === null) return undefined;
    const tick = () => {
      const remaining = sleepEndsAt - Date.now();
      if (remaining <= 0) {
        stopRef.current();
        return;
      }
      const level = sleepFadeLevel(remaining);
      if (level < 1) fadeToRef.current(level);
    };
    tick();
    const timer = window.setInterval(tick, SLEEP_TICK_MS);
    return () => window.clearInterval(timer);
  }, [sleepEndsAt]);

  // Lock screen and headset buttons. Pause lets the stream go; play takes
  // the station up again (also after it failed).
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const resumeRef = useRef(resume);
  resumeRef.current = resume;
  useEffect(() => {
    if (!hasMediaSession()) return undefined;
    const session = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => resumeRef.current()],
      ['pause', () => pauseRef.current()],
      ['stop', () => stopRef.current()],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // An action this browser does not know.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // Same as above.
        }
      }
    };
  }, []);

  // Back online: try the station straight away instead of at the next retry.
  useEffect(() => {
    const onOnline = () => {
      if (sessionRef.current && retryTimerRef.current !== null) {
        clearTimer(retryTimerRef);
        connectRef.current(true);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // A Music Assistant player: its own state says whether the station plays.
  const playerState = activeTarget?.kind === 'player' ? states[activeTarget.entityId]?.state : undefined;
  useEffect(() => {
    if (activeTarget?.kind !== 'player') return undefined;
    if (playerState === 'playing') {
      setStatus('playing');
      return undefined;
    }
    if (status === 'playing' && (playerState === 'idle' || playerState === 'off' || playerState === 'paused')) {
      // Stopped from elsewhere: the TV remote, the Music Assistant app.
      setStation(null);
      setActiveTarget(null);
      setStatus('idle');
      endSleep();
      return undefined;
    }
    if (status !== 'connecting') return undefined;
    const timer = window.setTimeout(() => {
      setStatus('error');
      setErrorKind('player');
    }, PLAYER_START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [activeTarget, endSleep, playerState, status]);

  useEffect(() => () => stopDevice(), [stopDevice]);

  const setVolume = useCallback((next: number, options?: { final?: boolean }) => {
    const level = clampVolume(next);
    const target = activeTargetRef.current;
    if (target?.kind === 'player') {
      if (!options?.final) return;
      void callServiceRef.current('media_player', 'volume_set', {
        entity_id: target.entityId,
        volume_level: roundVolume(level),
      });
      // Set during a fade: that is the level to give back at the end.
      if (playerFadeRef.current?.entityId === target.entityId) playerFadeRef.current.base = roundVolume(level);
      return;
    }
    deviceVolumeRef.current = level;
    setDeviceVolume(level);
    applyDeviceVolume();
    if (options?.final) safeSetItem(getSafeStorage(), VOLUME_STORAGE_KEY, String(roundVolume(level)));
  }, []);

  // ── Recently played and favourites ─────────────────────────────────────

  const stationUri = station?.uri ?? null;
  useEffect(() => {
    if (status !== 'playing' || !stationUri || recentUris[0] === stationUri) return;
    const next = pushRecentStation(recentUris, stationUri);
    setRecentUris(next);
    safeSetItem(getSafeStorage(), RECENT_STORAGE_KEY, JSON.stringify(next));
  }, [recentUris, stationUri, status]);
  const recent = useMemo(() => recentStationsFrom(recentUris, stations), [recentUris, stations]);

  // Shown at once; put back, with a word, if Music Assistant does not take it.
  const toggleFavorite = useCallback(
    (target: RadioStation) => {
      const favorite = !target.favorite;
      const apply = (value: boolean) => {
        setStations((current) => withFavorite(current, target.uri, value));
        setStation((current) =>
          current && current.uri === target.uri && current.favorite !== value ? { ...current, favorite: value } : current,
        );
      };
      apply(favorite);
      void callApiRef.current<unknown>(
        { type: 'casaui/radio/favorite', uri: target.uri, favorite },
        { reportError: false },
      )
        .catch(() => null)
        .then((result) => {
          if (result === null) {
            apply(!favorite);
            showNotice('favoriteFailed');
            return;
          }
          fetchStationsRef.current(false);
        });
    },
    [showNotice],
  );

  const selectTarget = useCallback((target: RadioTarget) => {
    setSelectedTarget(target);
    storeTarget(target);
  }, []);

  const volume =
    activeTarget?.kind === 'player'
      ? playerVolume(states[activeTarget.entityId]?.rawAttributes)
      : deviceVolumeAdjustable
        ? deviceVolume
        : null;

  const value = useMemo<RadioContextValue>(
    () => ({
      stations,
      stationsStatus,
      loadStations,
      players,
      canPlayOnDevice,
      selectedTarget,
      selectTarget,
      station,
      activeTarget,
      status,
      errorKind,
      volume,
      play,
      retry,
      resume,
      stop,
      setVolume,
      recent,
      toggleFavorite,
      notice,
      sleepTimer,
      setSleepTimer,
    }),
    [
      activeTarget,
      canPlayOnDevice,
      errorKind,
      loadStations,
      notice,
      play,
      players,
      recent,
      resume,
      retry,
      selectTarget,
      selectedTarget,
      setSleepTimer,
      setVolume,
      sleepTimer,
      station,
      stations,
      stationsStatus,
      status,
      stop,
      toggleFavorite,
      volume,
    ],
  );

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}

export function useRadioPlayer() {
  return useContext(RadioContext);
}
