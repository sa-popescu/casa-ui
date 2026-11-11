import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { getSafeStorage, safeGetItem, safeSetItem } from '../../services/safeStorage';
import {
  clampVolume,
  listRadioPlayers,
  parseRecentStations,
  playerVolume,
  radioStreamPath,
  roundVolume,
  silentWavBytes,
  type RadioStation,
  type RadioTarget,
} from './radioModel';
import { detectAdjustableVolume } from './player/radioDeviceSupport';
import { RECENT_STORAGE_KEY, VOLUME_STORAGE_KEY, readStoredTarget, readStoredVolume, storeTarget } from './player/radioPlayerStorage';
import { NOTICE_MS, PLAYER_START_TIMEOUT_MS, clearTimer } from './player/radioPlayerTimings';
import type {
  RadioContextValue,
  RadioErrorKind,
  RadioNotice,
  RadioPlayerProviderProps,
  RadioSleepTimer,
  RadioStatus,
} from './player/radioPlayerTypes';
import { useRadioAudioElement } from './player/useRadioAudioElement';
import { useRadioDevicePlayback } from './player/useRadioDevicePlayback';
import { useRadioLockScreenButtons } from './player/useRadioLockScreenButtons';
import { useRadioPlayActions } from './player/useRadioPlayActions';
import { useRadioRecentAndFavorites } from './player/useRadioRecentAndFavorites';
import { useRadioSleepCountdown } from './player/useRadioSleepCountdown';
import { useRadioSleepFade } from './player/useRadioSleepFade';
import { useRadioStationList } from './player/useRadioStationList';

export type {
  RadioContextValue,
  RadioErrorKind,
  RadioNotice,
  RadioSleepTimer,
  RadioStatus,
} from './player/radioPlayerTypes';

const RadioContext = createContext<RadioContextValue | null>(null);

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

  const { fetchStationsRef, loadStations } = useRadioStationList({
    connected,
    callApiRef,
    stationsStatusRef,
    noticeTimerRef,
    setStations,
    setStationsStatus,
  });

  // ── This device ─────────────────────────────────────────────────────────

  const { connectRef, handleFailure, ensureAudio } = useRadioAudioElement({
    audioRef,
    generationRef,
    failedGenerationRef,
    sessionRef,
    retryTimerRef,
    stallTimerRef,
    stableTimerRef,
    deviceVolumeRef,
    fadeLevelRef,
    isSilence,
    setStatus,
    setErrorKind,
  });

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

  const { startDevice, stopDevice, pause, resume } = useRadioDevicePlayback({
    audioRef,
    generationRef,
    sessionRef,
    activeTargetRef,
    stationRef,
    silentUrl,
    clearAllTimers,
    connectDevice,
    ensureAudio,
    setStatus,
    setErrorKind,
  });

  // ── Sleep timer ─────────────────────────────────────────────────────────

  const { endSleep, fadeToRef } = useRadioSleepFade({
    fadeLevelRef,
    playerFadeRef,
    activeTargetRef,
    statesRef,
    callServiceRef,
    applyDeviceVolume,
    setSleepTimerState,
  });

  // ── Shared ──────────────────────────────────────────────────────────────

  const { stop, play, retry } = useRadioPlayActions({
    activeTargetRef,
    stationRef,
    playerAttemptRef,
    callServiceRef,
    selectedTarget,
    canPlayOnDevice,
    startDevice,
    stopDevice,
    endSleep,
    setStation,
    setActiveTarget,
    setStatus,
    setErrorKind,
  });

  const { setSleepTimer, stopRef } = useRadioSleepCountdown({
    sleepTimer,
    stop,
    endSleep,
    fadeToRef,
    setSleepTimerState,
  });

  useRadioLockScreenButtons({ pause, resume, stopRef });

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
    // connectRef is a ref, made in useRadioAudioElement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const { recent, toggleFavorite } = useRadioRecentAndFavorites({
    status,
    station,
    stations,
    recentUris,
    setRecentUris,
    setStations,
    setStation,
    callApiRef,
    fetchStationsRef,
    showNotice,
  });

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
