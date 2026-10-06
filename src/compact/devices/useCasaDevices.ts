import { useCallback, useEffect, useRef, useState } from 'react';
import { DEVICE_LIST_TYPE, parseDeviceList, type DeviceInfo } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useDeviceAgent } from './DeviceAgent';

// The list follows who comes and goes without asking too often.
const REFRESH_MS = 10_000;
// A device tells what changed a moment after it was asked to.
const SETTLE_MS = 700;

/**
 * The devices of the home for the pages in Settings: the list, kept fresh
 * while the page shows, and a way to send one of them a command.
 */
export function useCasaDevices({ connected, callApi }: { connected: boolean; callApi?: DashboardHaApiCaller }) {
  const agent = useDeviceAgent();
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const settleTimer = useRef<number | null>(null);

  const ask = useCallback((message: Record<string, unknown>) => {
    const call = callApiRef.current;
    return call ? call(message, { reportError: false, throwOnError: true }) : Promise.reject(new Error('Home Assistant is not connected.'));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = parseDeviceList(await ask({ type: DEVICE_LIST_TYPE }));
      setDevices(list ?? []);
      setFailed(list === null);
    } catch {
      setFailed(true);
    }
  }, [ask]);

  /** Asks again once the device had the time to say what changed. */
  const refreshSoon = useCallback(() => {
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      void refresh();
    }, SETTLE_MS);
  }, [refresh]);

  const usable = connected && callApi !== undefined && agent !== null && agent.available;
  const enabled = agent?.enabled ?? false;
  useEffect(() => {
    if (!usable) return undefined;
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [enabled, refresh, usable]);

  useEffect(
    () => () => {
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  const send = useCallback(
    async (message: Record<string, unknown>) => {
      try {
        await ask(message);
        setFailed(false);
      } catch {
        setFailed(true);
      }
      refreshSoon();
    },
    [ask, refreshSoon],
  );

  return { agent, usable, devices, failed, setFailed, ask, refresh, refreshSoon, send };
}
