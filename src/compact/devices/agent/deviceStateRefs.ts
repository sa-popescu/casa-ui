// What this device says about itself, kept in refs: the report reads them at
// the moment it is sent, and the part that owns each one writes it.
import { useRef, type RefObject } from 'react';
import type { DeviceCameraState } from '../../../services/deviceProtocol';

export type DeviceStateRefs = {
  audioRef: RefObject<HTMLAudioElement | null>;
  // Whether the media player has something loaded (playing or paused).
  hasMediaRef: RefObject<boolean>;
  audioAllowedRef: RefObject<boolean>;
  batteryRef: RefObject<{ level: number | null; charging: boolean | null }>;
  cameraStateRef: RefObject<DeviceCameraState>;
  // What another device asked of this screen, as it is reported.
  dimRef: RefObject<number>;
  lockedRef: RefObject<boolean>;
  // Base mode: the parent page is older than this app (the page inside it was
  // reloaded after an update, the parent was not) and refuses a state with a
  // key it does not know, so the device says only what that page knows. Kept
  // for this page load and never stored: a reloaded parent takes everything.
  baseModeRef: RefObject<boolean>;
};

export function useDeviceStateRefs(): DeviceStateRefs {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasMediaRef = useRef(false);
  const audioAllowedRef = useRef(false);
  const batteryRef = useRef<{ level: number | null; charging: boolean | null }>({ level: null, charging: null });
  const cameraStateRef = useRef<DeviceCameraState>('off');
  const dimRef = useRef(0);
  const lockedRef = useRef(false);
  const baseModeRef = useRef(false);
  return { audioRef, hasMediaRef, audioAllowedRef, batteryRef, cameraStateRef, dimRef, lockedRef, baseModeRef };
}
