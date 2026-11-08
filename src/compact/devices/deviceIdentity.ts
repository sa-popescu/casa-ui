import { DEVICE_MAX_NAME_LENGTH, isDeviceId, isDeviceName } from '../../services/deviceProtocol';

/**
 * Who this browser is as a Casa UI device: an id it makes once and keeps, a
 * name its owner can change, whether it opted in, whether its camera may be
 * watched from the others and whether it says so on its screen while it sends
 * (both chosen on the device itself, never from afar), and whether the page
 * may reload itself when it lost Home Assistant for too long (on unless its
 * owner turned it off, see connectionRecovery.ts).
 * Kept in this browser's storage, so every tab of it is the same device.
 */

export type DeviceIdentity = {
  id: string;
  name: string;
  enabled: boolean;
  camera: boolean;
  cameraNotice: boolean;
  recovery: boolean;
};

const STORAGE_KEY = 'casaui.device.v1';

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** "Edge Windows", "Chrome Android": enough to tell the devices of a home apart. */
export function defaultDeviceName(userAgent: string): string {
  const browser = /Edg(?:A|iOS)?\//.test(userAgent)
    ? 'Edge'
    : /Firefox\/|FxiOS\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\/|CriOS\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const system = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone/.test(userAgent)
      ? 'iPhone'
      : /iPad/.test(userAgent)
        ? 'iPad'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'Mac'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : '';
  return `${browser} ${system}`.trim();
}

export function cleanDeviceName(value: string): string | null {
  const name = value.trim().slice(0, DEVICE_MAX_NAME_LENGTH).trim();
  return isDeviceName(name) ? name : null;
}

function parse(raw: string | null): DeviceIdentity | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { id, name, enabled, camera, cameraNotice, recovery } = value as Record<string, unknown>;
    if (!isDeviceId(id) || !isDeviceName(name)) return null;
    // The on-screen notice shows only where its owner turned it on; the
    // device's own system camera indicator shows regardless. Recovery is on
    // for identities stored before it existed.
    return {
      id,
      name: name.trim(),
      enabled: enabled === true,
      camera: camera === true,
      cameraNotice: cameraNotice === true,
      recovery: recovery !== false,
    };
  } catch {
    return null;
  }
}

/** This browser's identity, made on first use. Not stored until it changes. */
export function readDeviceIdentity(): DeviceIdentity {
  let stored: DeviceIdentity | null = null;
  try {
    stored = parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    stored = null;
  }
  if (stored) return stored;
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return { id: randomId(), name: defaultDeviceName(userAgent), enabled: false, camera: false, cameraNotice: false, recovery: true };
}

/** False when the browser keeps nothing (private mode): the device would be a new one on every visit. */
export function storeDeviceIdentity(identity: DeviceIdentity): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
    return true;
  } catch {
    return false;
  }
}
