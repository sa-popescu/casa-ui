import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { DeviceInfo } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import type { DeviceAgentValue } from './agent/agentTypes';
import { useDeviceStateRefs } from './agent/deviceStateRefs';
import { useBatteryReport } from './agent/useBatteryReport';
import { useCommandPoll } from './agent/useCommandPoll';
import { useConnectionRecovery } from './agent/useConnectionRecovery';
import { useDeviceAudio } from './agent/useDeviceAudio';
import { useDeviceCameraFeed } from './agent/useDeviceCameraFeed';
import { useDeviceCommands } from './agent/useDeviceCommands';
import { useDeviceEndings } from './agent/useDeviceEndings';
import { useDeviceIdentity } from './agent/useDeviceIdentity';
import { useDeviceMusic } from './agent/useDeviceMusic';
import { useDeviceReport } from './agent/useDeviceReport';
import { useScreenRequests } from './agent/useScreenRequests';
import { useShownMessages } from './agent/useShownMessages';
import { DeviceOverlays } from './DeviceOverlays';

/**
 * This browser as a Casa UI device (custom_components/casaui/devices.py): once
 * its owner opts in, it registers, keeps one request waiting for commands and
 * plays what its media player in Home Assistant is asked to play, in an
 * <audio> element of its own. Radio on this device and this player never
 * sound together: starting one stops the other. What another device asks of
 * its screen (black, a dark layer, no touches for a while, a message that
 * stays) is drawn over every page by DeviceOverlays.
 *
 * This file puts the parts together; each part is a file under agent/. The
 * hooks with effects are called in the order the effects must run in.
 */

const DeviceAgentContext = createContext<DeviceAgentValue | null>(null);

type DeviceAgentProviderProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  // The route this page shows, said with every request.
  page: string;
  onNavigate: (route: string) => void;
  children: ReactNode;
};

export function DeviceAgentProvider({ connected, callApi, callService, page, onNavigate, children }: DeviceAgentProviderProps) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const [available, setAvailable] = useState(true);
  const [info, setInfo] = useState<DeviceInfo | null>(null);

  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const callServiceRef = useRef(callService);
  callServiceRef.current = callService;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  // Set below, once `rename` exists; read when a command arrives.
  const renameRef = useRef<(name: string) => void>(() => undefined);
  // Likewise for the recovery switch, asked for from another device.
  const recoveryRef = useRef<(on: boolean) => void>(() => undefined);
  const radioRef = useRef(radio);
  radioRef.current = radio;
  const pageRef = useRef(page);
  pageRef.current = page;
  const tRef = useRef(t);
  tRef.current = t;
  // When Home Assistant last answered this device: what the recovery decides on.
  const lastContactRef = useRef(Date.now());
  // Ends the poll loop's wait early, once the page is back.
  const wakeRef = useRef<(() => void) | null>(null);

  const ask = useCallback(
    (message: Record<string, unknown>) => callApiRef.current(message, { reportError: false, throwOnError: true }),
    [],
  );

  const { identity, identityRef, enable, disable, rename, setCameraNotice, setRecovery, allowCamera } = useDeviceIdentity({
    ask,
    lastContactRef,
    setInfo,
    setAvailable,
  });
  renameRef.current = rename;
  recoveryRef.current = setRecovery;

  const refs = useDeviceStateRefs();
  const { snapshot, report, reportTimer } = useDeviceReport({ ask, identityRef, pageRef, refs });
  const { ensureAudio, startAudio, stopAudio } = useDeviceAudio({ refs, report, tRef });
  const { cameraLive, startCamera, stopCamera, cameraRef, cameraTimer } = useDeviceCameraFeed({
    ask,
    report,
    identityRef,
    cameraStateRef: refs.cameraStateRef,
  });
  const { showBlack, dim, applyDim, lockedUntil, lockTouch, unlockTouch, lockTimer } = useScreenRequests({
    report,
    dimRef: refs.dimRef,
    lockedRef: refs.lockedRef,
  });
  const { messages, showMessage, closeMessage, clearMessages, seeMessage, messageTimers } = useShownMessages({ ask, identityRef });

  const handle = useDeviceCommands({
    refs,
    radioRef,
    onNavigateRef,
    renameRef,
    recoveryRef,
    report,
    ensureAudio,
    startAudio,
    stopAudio,
    startCamera,
    stopCamera,
    showBlack,
    applyDim,
    lockTouch,
    unlockTouch,
    showMessage,
  });

  // The radio started on this device: the media player's sound makes room.
  const radioOnDevice = radio?.activeTarget?.kind === 'device' && (radio.status === 'connecting' || radio.status === 'playing');
  useEffect(() => {
    if (radioOnDevice) stopAudio();
  }, [radioOnDevice, stopAudio]);

  const { id: deviceId, name, enabled } = identity;
  const recoveryOn = identity.recovery;
  const cameraAllowed = identity.camera;
  const cameraNotice = identity.cameraNotice;

  useCommandPoll({
    enabled,
    connected,
    available,
    deviceId,
    name,
    ask,
    snapshot,
    handle,
    callServiceRef,
    baseModeRef: refs.baseModeRef,
    lastContactRef,
    wakeRef,
    setInfo,
    setAvailable,
  });
  useConnectionRecovery({ enabled, available, recoveryOn, lastContactRef, wakeRef });
  useDeviceEndings({
    enabled,
    cameraAllowed,
    report,
    reportTimer,
    audioRef: refs.audioRef,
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
  });
  useBatteryReport({ enabled, report, batteryRef: refs.batteryRef });

  const { linkMusic, setVolume, setMuted, controlPlayback } = useDeviceMusic({ ask, identityRef, callServiceRef, setInfo });

  const value = useMemo<DeviceAgentValue>(
    () => ({
      available,
      enabled,
      name,
      deviceId,
      info: enabled ? info : null,
      enable,
      disable,
      rename,
      linkMusic,
      setVolume,
      setMuted,
      controlPlayback,
      cameraAllowed,
      allowCamera,
      cameraNotice,
      setCameraNotice,
      recovery: recoveryOn,
      setRecovery,
    }),
    [
      allowCamera, available, cameraAllowed, cameraNotice, controlPlayback, deviceId, disable, enable, enabled, info,
      linkMusic, name, recoveryOn, rename, setCameraNotice, setMuted, setRecovery, setVolume,
    ],
  );
  return (
    <DeviceAgentContext.Provider value={value}>
      {children}
      <DeviceOverlays
        cameraNotice={cameraLive && cameraNotice}
        dim={dim}
        lockedUntil={lockedUntil}
        messages={messages}
        onCloseMessage={closeMessage}
        onSeenMessage={seeMessage}
      />
    </DeviceAgentContext.Provider>
  );
}

/** This browser as a device, or null where no agent runs (a page drawn on its own). */
export function useDeviceAgent() {
  return useContext(DeviceAgentContext);
}
