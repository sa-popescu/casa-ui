// What ends when this browser stops being a device or the page goes away: its
// sound, its camera, what was asked of its screen and the timers behind them.
// The effects keep the order they had in the provider, since the camera's end
// reports once more before the pending report is dropped.
import { useEffect, useRef, type RefObject } from 'react';
import type { DeviceCameraState } from '../../../services/deviceProtocol';
import type { CameraPublisher } from '../deviceCamera';

type DeviceEndingSources = {
  enabled: boolean;
  cameraAllowed: boolean;
  report: () => void;
  reportTimer: RefObject<number | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  stopAudio: () => void;
  stopCamera: (state?: DeviceCameraState) => void;
  cameraRef: RefObject<CameraPublisher | null>;
  cameraTimer: RefObject<number | null>;
  lockTimer: RefObject<number | null>;
  messageTimers: RefObject<Map<number, number>>;
  showBlack: (shown: boolean) => void;
  applyDim: (level: number) => void;
  unlockTouch: () => void;
  clearMessages: () => void;
};

export function useDeviceEndings({
  enabled,
  cameraAllowed,
  report,
  reportTimer,
  audioRef,
  stopAudio,
  stopCamera,
  cameraRef,
  cameraTimer,
  lockTimer,
  messageTimers,
  showBlack,
  applyDim,
  unlockTouch,
  clearMessages,
}: DeviceEndingSources) {
  // The device stops being one: its sound and its camera end with it.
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
    [cameraRef, cameraTimer, lockTimer, messageTimers],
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
      // Both refs are read when the page goes away, on purpose: the timer and
      // the <audio> element of that moment are the ones to end, not those of
      // the first render. The rule cannot see that they are no DOM nodes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (reportTimer.current !== null) window.clearTimeout(reportTimer.current);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      audioRef.current?.pause();
    };
  }, [audioRef, report, reportTimer]);
}
