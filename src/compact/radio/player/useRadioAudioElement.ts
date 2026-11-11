// This device's <audio> element: made once, watched for stalls and errors,
// and what happens when an attempt to play a station fails.
import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { clampVolume, reconnectDelay } from '../radioModel';
import { hasMediaSession } from './radioDeviceSupport';
import { MAX_FIRST_CONNECT_ATTEMPTS, STABLE_PLAYBACK_MS, STALL_TIMEOUT_MS, clearTimer } from './radioPlayerTimings';
import type { RadioDeviceSession, RadioErrorKind, RadioStatus, TimerRef } from './radioPlayerTypes';

type RadioAudioElementSources = {
  audioRef: RefObject<HTMLAudioElement | null>;
  generationRef: RefObject<number>;
  failedGenerationRef: RefObject<number>;
  sessionRef: RefObject<RadioDeviceSession | null>;
  retryTimerRef: TimerRef;
  stallTimerRef: TimerRef;
  stableTimerRef: TimerRef;
  deviceVolumeRef: RefObject<number>;
  fadeLevelRef: RefObject<number>;
  isSilence: (audio: HTMLAudioElement) => boolean;
  setStatus: Dispatch<SetStateAction<RadioStatus>>;
  setErrorKind: Dispatch<SetStateAction<RadioErrorKind | null>>;
};

export function useRadioAudioElement({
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
}: RadioAudioElementSources) {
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
    [
      // From the provider: they never change, and are listed for the lint rule only.
      audioRef, failedGenerationRef, generationRef, retryTimerRef, sessionRef, setErrorKind, setStatus,
      stableTimerRef, stallTimerRef,
    ],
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
    // isSilence is made anew by the provider on every render and only reads a
    // ref. Listed, it would rebuild ensureAudio on every render, and with it
    // every callback down to the context value. The refs and setters stay out
    // of the list with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleFailure]);

  return { connectRef, handleFailure, ensureAudio };
}
