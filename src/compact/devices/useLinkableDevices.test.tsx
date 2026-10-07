// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_LINK_MUSIC_TYPE, DEVICE_LIST_TYPE } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { HaApiProvider } from '../shell/HaApiContext';
import { useLinkableDevices } from './useLinkableDevices';

const TABLET = '0123456789abcdef0123456789abcdef';
const LAPTOP = 'fedcba9876543210fedcba9876543210';
const AWAY = '00000000000000000000000000000001';
const TABLET_PLAYER = 'media_player.casa_ui_tablet_2';
const LAPTOP_PLAYER = 'media_player.casa_ui_laptop_2';

const device = (deviceId: string, name: string, fields: Record<string, unknown> = {}) => ({
  device_id: deviceId,
  name,
  entity_id: `media_player.casa_ui_${name.toLowerCase()}`,
  music_player: null,
  online: true,
  state: {},
  ...fields,
});

/** Home Assistant with three devices; the tablet becomes a player when asked. */
function fakeHome({ links = true }: { links?: boolean } = {}) {
  let tabletLinked = false;
  const sent: Array<Record<string, unknown>> = [];
  const callApi: DashboardHaApiCaller = (message) => {
    sent.push(message);
    const tablet = device(TABLET, 'Tablet', tabletLinked ? { music_player: TABLET_PLAYER } : {});
    if (message.type === DEVICE_LINK_MUSIC_TYPE) {
      if (links) tabletLinked = true;
      // Music Assistant has not listed the player yet when the command answers.
      return Promise.resolve(device(TABLET, 'Tablet'));
    }
    if (message.type === DEVICE_LIST_TYPE) {
      return Promise.resolve({
        devices: [
          tablet,
          device(LAPTOP, 'Laptop', { music_player: LAPTOP_PLAYER }),
          device(AWAY, 'Phone', { online: false, state: null }),
        ],
      });
    }
    return Promise.reject(new Error('Unknown command.'));
  };
  return { callApi, sent: (type: string) => sent.filter((message) => message.type === type) };
}

const wrapperFor = (callApi: DashboardHaApiCaller) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <HaApiProvider connected callApi={callApi}>
        {children}
      </HaApiProvider>
    );
  };

async function pass(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useLinkableDevices', () => {
  it('offers the devices that are open and are not players yet', async () => {
    const home = fakeHome();
    const { result } = renderHook(() => useLinkableDevices([{ entityId: LAPTOP_PLAYER }], () => undefined), {
      wrapper: wrapperFor(home.callApi),
    });
    await pass();

    // Not the laptop, which is a player already, nor the phone, which is away.
    expect(result.current.devices.map((entry) => entry.name)).toEqual(['Tablet']);
  });

  it('makes a device a player when it is chosen, and hands the player over once it is listed', async () => {
    const home = fakeHome();
    const onReady = vi.fn();
    let players = [{ entityId: LAPTOP_PLAYER }];
    const { result, rerender } = renderHook(() => useLinkableDevices(players, onReady), { wrapper: wrapperFor(home.callApi) });
    await pass();

    act(() => result.current.choose(result.current.devices[0]!));
    expect(result.current.settingUp).toBe(TABLET);
    await pass(2_000);
    expect(home.sent(DEVICE_LINK_MUSIC_TYPE)).toEqual([{ type: DEVICE_LINK_MUSIC_TYPE, device_id: TABLET }]);
    // The device says it has a player; Home Assistant has not listed it yet.
    expect(onReady).not.toHaveBeenCalled();

    players = [...players, { entityId: TABLET_PLAYER }];
    rerender();
    await pass();
    expect(onReady).toHaveBeenCalledWith(TABLET_PLAYER);
    expect(result.current.settingUp).toBeNull();
    expect(result.current.devices).toEqual([]);
  });

  it('gives up when Music Assistant never takes the device', async () => {
    const home = fakeHome({ links: false });
    const onReady = vi.fn();
    const { result } = renderHook(() => useLinkableDevices([], onReady), { wrapper: wrapperFor(home.callApi) });
    await pass();

    act(() => result.current.choose(result.current.devices.find((entry) => entry.deviceId === TABLET)!));
    await pass(60_000);
    expect(onReady).not.toHaveBeenCalled();
    expect(result.current.settingUp).toBeNull();
  });

  it('offers nothing where no Home Assistant is behind the page', () => {
    const { result } = renderHook(() => useLinkableDevices([], () => undefined));
    expect(result.current.devices).toEqual([]);
  });
});
