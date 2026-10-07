import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import {
  DEVICE_LINK_MUSIC_TYPE,
  DEVICE_LIST_TYPE,
  parseDeviceInfo,
  parseDeviceList,
  type DeviceInfo,
} from '../../services/deviceProtocol';
import { useHaApi } from '../shell/HaApiContext';
import { publishToast } from '../shell/toastBus';
import { useDeviceAgent } from './DeviceAgent';

// The list follows who comes and goes without asking too often.
const REFRESH_MS = 15_000;
// How long a new Music Assistant player may take to show up, checked this often.
const LINK_CHECKS = 12;
const LINK_CHECK_MS = 2_000;
// How long Home Assistant may take to list the new player after that.
const LISTING_TIMEOUT_MS = 20_000;

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * The other Casa UI devices of the home that are open now and could play
 * music and radio, but are not Music Assistant players yet (only those play
 * the library and the stations). Choosing one sets it up: the integration
 * adds its media player to Music Assistant (casaui/device/link_music), which
 * takes a few seconds; `onReady` runs with the new player once it can be
 * used. Until now a device could only be set up from the device itself.
 */
export function useLinkableDevices(players: readonly { entityId: string }[], onReady: (entityId: string) => void) {
  const { t } = useI18n();
  const api = useHaApi();
  const agent = useDeviceAgent();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [settingUp, setSettingUp] = useState<string | null>(null);
  // The player to hand over as soon as Home Assistant lists it.
  const [awaited, setAwaited] = useState<{ entityId: string; name: string } | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const callApi = api?.callApi;
  const connected = api?.connected ?? false;

  const ask = useCallback(
    (message: Record<string, unknown>) =>
      callApi ? callApi(message, { reportError: false, throwOnError: true }) : Promise.reject(new Error('Home Assistant is not connected.')),
    [callApi],
  );

  useEffect(() => {
    if (!connected || !callApi) return undefined;
    let cancelled = false;
    const refresh = () => {
      ask({ type: DEVICE_LIST_TYPE }).then(
        (answer) => {
          const list = parseDeviceList(answer);
          if (!cancelled && list) setDevices(list);
        },
        // An older integration has no devices: nothing to offer.
        () => undefined,
      );
    };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ask, callApi, connected]);

  const failed = useCallback(
    (name: string) => {
      setSettingUp(null);
      setAwaited(null);
      publishToast({
        tone: 'failure',
        title: t('devices.link.failed', { name }),
        message: t('devices.thisDevice.failedHint'),
        dedupeKey: 'device-link-failed',
      });
    },
    [t],
  );

  useEffect(() => {
    if (!awaited) return undefined;
    if (players.some((player) => player.entityId === awaited.entityId)) {
      setAwaited(null);
      setSettingUp(null);
      onReadyRef.current(awaited.entityId);
      return undefined;
    }
    // Never listed: stop waiting and say so.
    const timer = window.setTimeout(() => failed(awaited.name), LISTING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [awaited, failed, players]);

  const choose = (device: DeviceInfo) => {
    if (settingUp) return;
    setSettingUp(device.deviceId);
    void (async () => {
      try {
        let linked = parseDeviceInfo(await ask({ type: DEVICE_LINK_MUSIC_TYPE, device_id: device.deviceId }));
        // Music Assistant adds the player, then Home Assistant its entity: a few seconds.
        for (let check = 0; check < LINK_CHECKS && !linked?.musicPlayer; check += 1) {
          await sleep(LINK_CHECK_MS);
          const list = parseDeviceList(await ask({ type: DEVICE_LIST_TYPE }));
          if (list) setDevices(list);
          linked = list?.find((entry) => entry.deviceId === device.deviceId) ?? linked;
        }
        if (!linked?.musicPlayer) return failed(device.name);
        setAwaited({ entityId: linked.musicPlayer, name: device.name });
      } catch {
        failed(device.name);
      }
    })();
  };

  // This device has its own choice ("this device"), which plays in the page.
  const linkable = devices.filter(
    (device) =>
      device.online &&
      device.entityId !== null &&
      device.deviceId !== agent?.deviceId &&
      !(device.musicPlayer && players.some((player) => player.entityId === device.musicPlayer)),
  );

  return { devices: linkable, settingUp, choose };
}
