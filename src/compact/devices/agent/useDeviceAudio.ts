// The <audio> element this device plays its media player's sound in: made on
// first use, started (with the tap the browser may ask for) and stopped.
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { useI18n } from '../../../i18n/I18nProvider';
import { publishToast } from '../../shell/toastBus';
import type { DeviceStateRefs } from './deviceStateRefs';
import { markPlaying } from './resumeMark';

// What counts for the browser as someone being there, after which a page may
// make sound: a finger lifted, a mouse button, a key.
const RETRY_SOUND_EVENTS = ['pointerup', 'keydown'] as const;

type DeviceAudioSources = {
  refs: DeviceStateRefs;
  report: () => void;
  tRef: RefObject<ReturnType<typeof useI18n>['t']>;
};

export function useDeviceAudio({ refs, report, tRef }: DeviceAudioSources) {
  const { audioRef, hasMediaRef, audioAllowedRef } = refs;
  // The listener waiting for a tap to start the sound, while there is one:
  // it is taken off the window when the agent goes, tap or no tap.
  const retryRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      const retry = retryRef.current;
      retryRef.current = null;
      if (retry) RETRY_SOUND_EVENTS.forEach((type) => window.removeEventListener(type, retry, { capture: true }));
    },
    [],
  );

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
  }, [audioAllowedRef, audioRef, hasMediaRef, report]);

  const startAudio = useCallback(
    (audio: HTMLAudioElement) => {
      audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          // The browser wants a tap before a page may make sound.
          audioAllowedRef.current = false;
          // Any touch or key will do, also the one that wakes the screensaver
          // or closes the baby monitor: both cover the notice below.
          const waiting = retryRef.current;
          if (waiting) RETRY_SOUND_EVENTS.forEach((type) => window.removeEventListener(type, waiting, { capture: true }));
          const retry = () => {
            RETRY_SOUND_EVENTS.forEach((type) => window.removeEventListener(type, retry, { capture: true }));
            if (retryRef.current === retry) retryRef.current = null;
            if (hasMediaRef.current && audio.paused) void audio.play().catch(() => undefined);
          };
          RETRY_SOUND_EVENTS.forEach((type) => window.addEventListener(type, retry, { capture: true }));
          retryRef.current = retry;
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
    [audioAllowedRef, hasMediaRef, report, tRef],
  );

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !hasMediaRef.current) return;
    hasMediaRef.current = false;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    report();
  }, [audioRef, hasMediaRef, report]);

  return { ensureAudio, startAudio, stopAudio };
}
