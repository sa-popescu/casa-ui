import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';
import {
  listRadioPlayers,
  parseLogosPending,
  parseRadioStations,
  radioStreamPath,
  reconnectDelay,
  silentWavBytes,
  stationLabel,
  type RadioPlayer,
  type RadioStation,
  type RadioTarget,
} from './radioModel';

export type RadioStatus = 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'error';
// Why playback stopped, shown in words by the UI.
export type RadioErrorKind = 'station' | 'player' | 'list';

type RadioContextValue = {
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
  volume: number;
  play: (station: RadioStation) => void;
  stop: () => void;
  setVolume: (volume: number) => void;
};

type ApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean },
) => Promise<TResponse | null>;

type RadioPlayerProviderProps = {
  connected: boolean;
  callApi: ApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HaArea[];
  // The panel bridge can sign the relay path (protocol 5).
  supportsRadioStream: boolean;
  children: ReactNode;
};

const TARGET_STORAGE_KEY = 'casaui.radio.target.v1';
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

/**
 * Radio for the whole app: one <audio> element that outlives page changes,
 * reconnects by itself when a stream drops, and shows on the lock screen;
 * or a Music Assistant player that is sent the station and watched.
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
  const [volume, setVolumeState] = useState(1);

  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Bumped by every connect and stop, so late answers of an older attempt
  // (a signature, a failed play) are ignored.
  const generationRef = useRef(0);
  // A failed attempt is reported by both the play() promise and the error
  // event; it must count once.
  const failedGenerationRef = useRef(-1);
  const sessionRef = useRef<{ uri: string; attempt: number; hasPlayed: boolean } | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const stableTimerRef = useRef<number | null>(null);
  const silentUrlRef = useRef<string | null>(null);
  const silentUrl = () => {
    if (!silentUrlRef.current) {
      silentUrlRef.current = URL.createObjectURL(new Blob([silentWavBytes()], { type: 'audio/wav' }));
    }
    return silentUrlRef.current;
  };
  const isSilence = (audio: HTMLAudioElement) => !audio.src || audio.src === silentUrlRef.current;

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

  // Home Assistant fetches logos in the background the first time; while it
  // does, the list is asked for again a few times so they appear by themselves.
  const logoRefreshesRef = useRef(0);
  const logoTimerRef = useRef<number | null>(null);
  const loadStations = useCallback(() => {
    if (!connected) return;
    setStationsStatus((current) => (current === 'ready' ? current : 'loading'));
    void callApiRef.current<unknown>({ type: 'casaui/radio/stations' }, { reportError: false }).then((result) => {
      if (result === null) {
        setStationsStatus((current) => (current === 'ready' ? current : 'error'));
        return;
      }
      setStations(parseRadioStations(result));
      setStationsStatus('ready');
      if (parseLogosPending(result) > 0 && logoRefreshesRef.current < MAX_LOGO_REFRESHES) {
        logoRefreshesRef.current += 1;
        if (logoTimerRef.current !== null) window.clearTimeout(logoTimerRef.current);
        logoTimerRef.current = window.setTimeout(() => {
          logoTimerRef.current = null;
          loadStationsRef.current();
        }, LOGO_REFRESH_MS);
      }
    });
  }, [connected]);
  const loadStationsRef = useRef(loadStations);
  loadStationsRef.current = loadStations;
  useEffect(
    () => () => {
      if (logoTimerRef.current !== null) window.clearTimeout(logoTimerRef.current);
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
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  }, [clearAllTimers]);

  // ── Shared ──────────────────────────────────────────────────────────────

  const stop = useCallback(() => {
    if (activeTarget?.kind === 'player') {
      void callService('media_player', 'media_stop', { entity_id: activeTarget.entityId });
    }
    stopDevice();
    setStation(null);
    setActiveTarget(null);
    setStatus('idle');
    setErrorKind(null);
  }, [activeTarget, callService, stopDevice]);

  const play = useCallback(
    (next: RadioStation) => {
      const target = selectedTarget.kind === 'device' && !canPlayOnDevice ? null : selectedTarget;
      if (!target) return;
      // One radio at a time: what played before stops, wherever it was.
      if (activeTarget?.kind === 'player' && (target.kind !== 'player' || target.entityId !== activeTarget.entityId)) {
        void callService('media_player', 'media_stop', { entity_id: activeTarget.entityId });
      }
      stopDevice();
      setStation(next);
      setActiveTarget(target);
      setErrorKind(null);

      if (target.kind === 'player') {
        setStatus('connecting');
        void callService('music_assistant', 'play_media', {
          entity_id: target.entityId,
          media_id: next.uri,
          media_type: 'radio',
        }).then((accepted) => {
          if (!accepted) {
            setStatus('error');
            setErrorKind('player');
          }
        });
        return;
      }

      // Inside the tap: a moment of silence unlocks the element on iOS, so
      // the real stream may start after the signature comes back.
      const audio = ensureAudio();
      audio.src = silentUrl();
      audio.play().catch(() => undefined);
      sessionRef.current = { uri: next.uri, attempt: 0, hasPlayed: false };
      connectDevice(false);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: stationLabel(next),
          artist: 'Radio',
          artwork: next.logo ? [{ src: next.logo, sizes: '96x96', type: 'image/webp' }] : [],
        });
        navigator.mediaSession.playbackState = 'playing';
      }
    },
    [activeTarget, callService, canPlayOnDevice, connectDevice, ensureAudio, selectedTarget, stopDevice],
  );

  // Lock screen and headset buttons. Pausing a live station means stopping it.
  const playRef = useRef(play);
  playRef.current = play;
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return undefined;
    const session = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => {
        const current = sessionRef.current;
        if (current) connectRef.current(true);
      }],
      ['pause', () => stopRef.current()],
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
      return undefined;
    }
    if (status !== 'connecting') return undefined;
    const timer = window.setTimeout(() => {
      setStatus('error');
      setErrorKind('player');
    }, PLAYER_START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [activeTarget, playerState, status]);

  useEffect(() => () => stopDevice(), [stopDevice]);

  const setVolume = useCallback(
    (next: number) => {
      const clamped = Math.min(1, Math.max(0, next));
      setVolumeState(clamped);
      if (audioRef.current) audioRef.current.volume = clamped;
    },
    [],
  );

  const selectTarget = useCallback((target: RadioTarget) => {
    setSelectedTarget(target);
    storeTarget(target);
  }, []);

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
      stop,
      setVolume,
    }),
    [
      activeTarget,
      canPlayOnDevice,
      errorKind,
      loadStations,
      play,
      players,
      selectTarget,
      selectedTarget,
      setVolume,
      station,
      stations,
      stationsStatus,
      status,
      stop,
      volume,
    ],
  );

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}

export function useRadioPlayer() {
  return useContext(RadioContext);
}
