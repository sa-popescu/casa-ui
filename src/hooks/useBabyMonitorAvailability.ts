import { useEffect, useState } from 'react';
import { canPlayLiveCameraHere } from './useCameraConnection';
import {
  createScriptProbe,
  detectBabyMonitor,
  readStoredBabyMonitorAvailability,
  storeBabyMonitorAvailability,
} from '../services/liveCamera/babyMonitorAvailability';

// One check per page load, shared by every caller.
let detection: Promise<boolean | null> | null = null;

function detectOnce() {
  if (!detection) {
    const attempt = detectBabyMonitor(createScriptProbe((url, init) => fetch(url, init)));
    detection = attempt;
    // An inconclusive check is tried again by the next caller.
    void attempt.then((result) => {
      if (result === null && detection === attempt) detection = null;
    });
  }
  return detection;
}

export function resetBabyMonitorAvailabilityForTests() {
  detection = null;
}

function safeLocalStorage() {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

// Whether the navigation offers the baby monitor. The monitor plays inside the
// Casa UI panel and in the installed app on Home Assistant's own address
// (canPlayLiveCameraHere); anywhere else the answer is no. The last answer is
// remembered on the device, so the entry does not blink in on every start; a
// check that cannot tell (offline) keeps it.
export function useBabyMonitorAvailability() {
  const inPanel = canPlayLiveCameraHere();
  const [available, setAvailable] = useState(() => inPanel && readStoredBabyMonitorAvailability(safeLocalStorage()));

  useEffect(() => {
    if (!inPanel) return;
    let cancelled = false;
    void detectOnce().then((result) => {
      if (cancelled || result === null) return;
      storeBabyMonitorAvailability(safeLocalStorage(), result);
      setAvailable(result);
    });
    return () => {
      cancelled = true;
    };
  }, [inPanel]);

  return available;
}
