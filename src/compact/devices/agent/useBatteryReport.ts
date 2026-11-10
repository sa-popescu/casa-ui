// The battery of this device, read once and followed, and the screensaver
// coming and going: both are reported as they change.
import { useEffect, type RefObject } from 'react';
import { subscribeScreensaverShown } from '../../tablet/screenBus';

// The Battery Status API, where the browser has it (Chromium, on https).
type BatteryManager = EventTarget & { level: number; charging: boolean };
type BatteryNavigator = Navigator & { getBattery?: () => Promise<BatteryManager> };
const BATTERY_EVENTS = ['levelchange', 'chargingchange'] as const;

type BatteryReportSources = {
  enabled: boolean;
  report: () => void;
  batteryRef: RefObject<{ level: number | null; charging: boolean | null }>;
};

export function useBatteryReport({ enabled, report, batteryRef }: BatteryReportSources) {
  // The battery, read once and followed, and the screensaver coming and going.
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let battery: BatteryManager | null = null;
    const read = () => {
      if (!battery) return;
      const level = Number.isFinite(battery.level) ? Math.round(battery.level * 100) : null;
      batteryRef.current = { level, charging: typeof battery.charging === 'boolean' ? battery.charging : null };
      report();
    };
    const getBattery = (navigator as BatteryNavigator).getBattery;
    if (typeof getBattery === 'function') {
      getBattery.call(navigator).then(
        (manager) => {
          if (cancelled) return;
          battery = manager;
          BATTERY_EVENTS.forEach((type) => manager.addEventListener(type, read));
          read();
        },
        () => undefined,
      );
    }
    const unsubscribe = subscribeScreensaverShown(report);
    return () => {
      cancelled = true;
      unsubscribe();
      if (battery) BATTERY_EVENTS.forEach((type) => battery?.removeEventListener(type, read));
    };
  }, [batteryRef, enabled, report]);
}
