// Playing on this device: starting a station, stopping it, and the pause and
// resume of the lock screen.
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { stationLabel, type RadioStation, type RadioTarget } from '../radioModel';
import { hasMediaSession } from './radioDeviceSupport';
import type { RadioDeviceSession, RadioErrorKind, RadioStatus } from './radioPlayerTypes';

type RadioDevicePlaybackSources = {
  audioRef: RefObject<HTMLAudioElement | null>;
  generationRef: RefObject<number>;
  sessionRef: RefObject<RadioDeviceSession | null>;
  activeTargetRef: RefObject<RadioTarget | null>;
  stationRef: RefObject<RadioStation | null>;
  silentUrl: () => string;
  clearAllTimers: () => void;
  connectDevice: (isRetry: boolean) => void;
  ensureAudio: () => HTMLAudioElement;
  setStatus: Dispatch<SetStateAction<RadioStatus>>;
  setErrorKind: Dispatch<SetStateAction<RadioErrorKind | null>>;
};

export function useRadioDevicePlayback({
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
}: RadioDevicePlaybackSources) {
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
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearAllTimers]);

  const resume = useCallback(() => {
    const current = stationRef.current;
    if (!current || activeTargetRef.current?.kind !== 'device') return;
    setErrorKind(null);
    startDevice(current);
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDevice]);

  return { startDevice, stopDevice, pause, resume };
}
