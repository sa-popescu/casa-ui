// The page noticing that it woke up or is being used, and the device
// reloading itself after too long without Home Assistant (connectionRecovery.ts).
import { useEffect, useRef, type RefObject } from 'react';
import {
  RECOVERY_CHECK_MS,
  decideRecovery,
  noteRecoveryReload,
  probeHomeAssistant,
  readRecoveryRecord,
  reloadWholeApp,
} from '../connectionRecovery';

// Someone uses the screen: no reload under their finger.
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;
// The page came back: shown again, back online, restored from the cache.
const WAKE_WINDOW_EVENTS = ['online', 'pageshow'] as const;

type ConnectionRecoverySources = {
  enabled: boolean;
  available: boolean;
  recoveryOn: boolean;
  // When Home Assistant last answered this device.
  lastContactRef: RefObject<number>;
  // Ends the poll loop's wait early, once the page is back.
  wakeRef: RefObject<(() => void) | null>;
};

export function useConnectionRecovery({ enabled, available, recoveryOn, lastContactRef, wakeRef }: ConnectionRecoverySources) {
  // When the page last woke up and when someone last used it: with the last
  // answer from Home Assistant, what the recovery decides on.
  const resumedAtRef = useRef(Date.now());
  const lastInputAtRef = useRef(0);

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
  }, [wakeRef]);

  // In-page recovery (connectionRecovery.ts): a device that has not heard
  // from Home Assistant for two minutes reloads itself, but only once the
  // server answers again, and a few times per half hour at most.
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
  }, [available, enabled, lastContactRef, recoveryOn]);
}
