// How this device looks right now (the snapshot) and the telling of it to
// Home Assistant once a change settles (the report).
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { DEVICE_BASE_STATE_KEYS, DEVICE_STATE_TYPE, type DeviceState } from '../../../services/deviceProtocol';
import { isScreensaverShown } from '../../tablet/screenBus';
import { isBlackScreenShown } from '../blackScreen';
import type { DeviceIdentity } from '../deviceIdentity';
import type { AgentAsk } from './agentTypes';
import type { DeviceStateRefs } from './deviceStateRefs';
import { isInstalledApp } from './installedApp';

// A change is told once it settles (a slider moving fires many).
const REPORT_DELAY_MS = 200;

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

// What a parent page that was not reloaded since an update still lets through.
const BASE_STATE_KEYS: readonly string[] = DEVICE_BASE_STATE_KEYS;

type DeviceReportSources = {
  ask: AgentAsk;
  identityRef: RefObject<DeviceIdentity>;
  // The route this page shows, said with every request.
  pageRef: RefObject<string>;
  refs: DeviceStateRefs;
};

export function useDeviceReport({ ask, identityRef, pageRef, refs }: DeviceReportSources) {
  const { audioRef, hasMediaRef, audioAllowedRef, batteryRef, cameraStateRef, dimRef, lockedRef, baseModeRef } = refs;
  const reportTimer = useRef<number | null>(null);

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
  }, [audioAllowedRef, audioRef, baseModeRef, batteryRef, cameraStateRef, dimRef, hasMediaRef, identityRef, lockedRef, pageRef]);

  // Once the agent is gone nothing is reported any more: its <audio> still
  // says "paused" a moment after it was stopped, and that would send a state
  // for a device that has just left.
  const goneRef = useRef(false);
  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
    };
  }, []);

  const report = useCallback(() => {
    if (goneRef.current) return;
    if (reportTimer.current !== null) window.clearTimeout(reportTimer.current);
    reportTimer.current = window.setTimeout(() => {
      reportTimer.current = null;
      const current = identityRef.current;
      if (!current.enabled) return;
      void ask({ type: DEVICE_STATE_TYPE, device_id: current.id, state: snapshot() }).catch(() => undefined);
    }, REPORT_DELAY_MS);
  }, [ask, identityRef, snapshot]);

  return { snapshot, report, reportTimer };
}
