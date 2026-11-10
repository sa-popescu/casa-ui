// The device as a player: linking it to Music Assistant, and the volume and
// playback controls of a device's media player in Home Assistant.
import { useCallback, type RefObject } from 'react';
import {
  DEVICE_LINK_MUSIC_TYPE,
  DEVICE_LIST_TYPE,
  parseDeviceInfo,
  parseDeviceList,
  type DeviceInfo,
} from '../../../services/deviceProtocol';
import type { DeviceIdentity } from '../deviceIdentity';
import type { AgentAsk, AgentCallServiceRef } from './agentTypes';
import { sleep } from './agentWaits';

// How long a new Music Assistant player may take to show up, checked this often.
const LINK_CHECKS = 12;
const LINK_CHECK_MS = 2_000;

type DeviceMusicSources = {
  ask: AgentAsk;
  identityRef: RefObject<DeviceIdentity>;
  callServiceRef: AgentCallServiceRef;
  setInfo: (info: DeviceInfo) => void;
};

export function useDeviceMusic({ ask, identityRef, callServiceRef, setInfo }: DeviceMusicSources) {
  const linkMusic = useCallback(async () => {
    const current = identityRef.current;
    let device = parseDeviceInfo(await ask({ type: DEVICE_LINK_MUSIC_TYPE, device_id: current.id }));
    // Music Assistant adds the player, then Home Assistant its entity: a few seconds.
    for (let check = 0; check < LINK_CHECKS && !device?.musicPlayer; check += 1) {
      await sleep(LINK_CHECK_MS);
      const devices = parseDeviceList(await ask({ type: DEVICE_LIST_TYPE }));
      device = devices?.find((entry) => entry.deviceId === current.id) ?? device;
    }
    if (device) setInfo(device);
    return device?.musicPlayer ?? null;
  }, [ask, identityRef, setInfo]);

  const setVolume = useCallback((entityId: string, level: number) => {
    void callServiceRef.current('media_player', 'volume_set', { entity_id: entityId, volume_level: Math.min(1, Math.max(0, level)) });
  }, [callServiceRef]);

  const setMuted = useCallback((entityId: string, muted: boolean) => {
    void callServiceRef.current('media_player', 'volume_mute', { entity_id: entityId, is_volume_muted: muted });
  }, [callServiceRef]);

  const controlPlayback = useCallback((entityId: string, action: 'media_play' | 'media_pause' | 'media_stop') => {
    void callServiceRef.current('media_player', action, { entity_id: entityId });
  }, [callServiceRef]);

  return { linkMusic, setVolume, setMuted, controlPlayback };
}
