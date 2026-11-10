// Who this device is and what its owner allowed (deviceIdentity.ts), with the
// actions that change it: opting in and out, the name, the camera, recovery.
import { useCallback, useRef, useState, type RefObject } from 'react';
import { DEVICE_REGISTER_TYPE, parseDeviceInfo, type DeviceInfo } from '../../../services/deviceProtocol';
import { askCameraPermission } from '../deviceCamera';
import { cleanDeviceName, readDeviceIdentity, storeDeviceIdentity, type DeviceIdentity } from '../deviceIdentity';
import { isOutdated } from './agentErrors';
import type { AgentAsk } from './agentTypes';

type DeviceIdentitySources = {
  ask: AgentAsk;
  // When Home Assistant last answered this device.
  lastContactRef: RefObject<number>;
  setInfo: (info: DeviceInfo) => void;
  setAvailable: (available: boolean) => void;
};

export function useDeviceIdentity({ ask, lastContactRef, setInfo, setAvailable }: DeviceIdentitySources) {
  const [identity, setIdentity] = useState<DeviceIdentity>(() => readDeviceIdentity());
  const identityRef = useRef(identity);
  identityRef.current = identity;

  const update = useCallback((change: Partial<DeviceIdentity>) => {
    const next = { ...identityRef.current, ...change };
    identityRef.current = next;
    storeDeviceIdentity(next);
    setIdentity(next);
  }, []);

  const enable = useCallback(async () => {
    const current = identityRef.current;
    try {
      const registration = parseDeviceInfo(await ask({ type: DEVICE_REGISTER_TYPE, device_id: current.id, name: current.name }));
      lastContactRef.current = Date.now();
      if (registration) setInfo(registration);
    } catch (error) {
      if (isOutdated(error)) setAvailable(false);
      return false;
    }
    update({ enabled: true });
    return true;
  }, [ask, lastContactRef, setAvailable, setInfo, update]);

  const disable = useCallback(() => update({ enabled: false }), [update]);

  const rename = useCallback(
    (value: string) => {
      const next = cleanDeviceName(value);
      if (next && next !== identityRef.current.name) update({ name: next });
    },
    [update],
  );

  const setCameraNotice = useCallback((shown: boolean) => update({ cameraNotice: shown }), [update]);
  const setRecovery = useCallback((on: boolean) => update({ recovery: on }), [update]);

  const allowCamera = useCallback(
    async (allowed: boolean) => {
      if (allowed && !(await askCameraPermission())) return false;
      update({ camera: allowed });
      return true;
    },
    [update],
  );

  return { identity, identityRef, enable, disable, rename, setCameraNotice, setRecovery, allowCamera };
}
