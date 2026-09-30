/*
 * The two Home Assistant answers the House health page reads besides the
 * states and the registries, parsed defensively: config_entries/get (every
 * integration entry and whether it loaded) and zha/devices (the Zigbee
 * network). Both requests go out as exactly `{ type }`, the only shape the
 * panel bridge passes (docs/home-assistant-panel-bridge.md).
 *
 * Shapes checked against Home Assistant 2026.9.4:
 * - config_entries/get answers a list of { entry_id, domain, title, source,
 *   state, reason, error_reason_translation_key, disabled_by, ... }. Any
 *   signed-in user may send it.
 * - zha/devices answers a list of { ieee, name, user_given_name, manufacturer,
 *   model, device_type, power_source, lqi, rssi, last_seen, available,
 *   device_reg_id, area_id, ... }. Home Assistant answers administrators only.
 */

export const CONFIG_ENTRIES_GET_TYPE = 'config_entries/get';
export const ZHA_DEVICES_TYPE = 'zha/devices';

export function buildConfigEntriesRequest(): Record<string, unknown> {
  return { type: CONFIG_ENTRIES_GET_TYPE };
}

export function buildZhaDevicesRequest(): Record<string, unknown> {
  return { type: ZHA_DEVICES_TYPE };
}

export type HaConfigEntry = {
  entryId: string;
  domain: string;
  title: string;
  /** loaded, setup_error, migration_error, setup_retry, not_loaded, failed_unload, setup_in_progress… */
  state: string;
  /** Home Assistant's own words for a failed setup, often an exception text. */
  reason?: string;
  /** The translation key Home Assistant gives instead of (or with) a reason. */
  reasonKey?: string;
  disabledBy?: string;
  /** "ignore" marks a discovery the owner chose to ignore. */
  source?: string;
};

export type ZhaDeviceRole = 'coordinator' | 'router' | 'end_device' | 'unknown';
export type ZhaPowerSource = 'mains' | 'battery' | 'unknown';

export type ZhaDevice = {
  ieee: string;
  name: string;
  manufacturer?: string;
  model?: string;
  role: ZhaDeviceRole;
  power: ZhaPowerSource;
  /** Link Quality Indicator of the last message heard, 0-255; null when never measured. */
  lqi: number | null;
  /** Received signal strength in dBm; null when never measured. */
  rssi: number | null;
  lastSeenMs?: number;
  available: boolean;
  /** The device registry id, for the device page. */
  deviceId?: string;
  areaId?: string;
};

// A list this long is not a house; it is a payload to refuse.
const MAX_ITEMS = 2_000;
const MAX_TEXT = 2_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, max = 200): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** config_entries/get as a list, or null when the answer is not one. */
export function parseConfigEntries(payload: unknown): HaConfigEntry[] | null {
  if (!Array.isArray(payload)) return null;
  return payload.slice(0, MAX_ITEMS).flatMap((entry): HaConfigEntry[] => {
    if (!isRecord(entry)) return [];
    const entryId = text(entry.entry_id);
    const domain = text(entry.domain);
    const state = text(entry.state);
    if (!entryId || !domain || !state) return [];
    return [{
      entryId,
      domain,
      title: text(entry.title) ?? domain,
      state,
      reason: text(entry.reason, MAX_TEXT),
      reasonKey: text(entry.error_reason_translation_key),
      disabledBy: text(entry.disabled_by),
      source: text(entry.source),
    }];
  });
}

/**
 * ZHA's last_seen is the server's local time without a zone
 * ("2026-09-30T11:54:28"), which JavaScript reads as the viewer's local time.
 * In the house that is the same zone; from abroad the age is off by the
 * difference, which is why the page only ever shows it as an age.
 */
export function parseZhaLastSeen(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value < 10_000_000_000 ? value * 1000 : value;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return undefined;
  const parsed = Date.parse(value.trim().replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseRole(value: unknown): ZhaDeviceRole {
  const role = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (role === 'coordinator') return 'coordinator';
  if (role === 'router') return 'router';
  if (role === 'enddevice' || role === 'end_device' || role === 'end device') return 'end_device';
  return 'unknown';
}

// ZHA says "Mains" for a mains-powered device and "Battery or Unknown"
// otherwise; zigpy's own names ("Mains (single phase)", "Battery") are
// accepted too.
function parsePower(value: unknown): ZhaPowerSource {
  const power = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (power.startsWith('mains') || power.includes('dc source')) return 'mains';
  if (power.includes('battery')) return 'battery';
  return 'unknown';
}

/** zha/devices as a list, or null when the answer is not one. */
export function parseZhaDevices(payload: unknown): ZhaDevice[] | null {
  if (!Array.isArray(payload)) return null;
  return payload.slice(0, MAX_ITEMS).flatMap((device): ZhaDevice[] => {
    if (!isRecord(device)) return [];
    const ieee = text(device.ieee, 64);
    if (!ieee) return [];
    const lqi = finiteNumber(device.lqi);
    const rssi = finiteNumber(device.rssi);
    return [{
      ieee,
      name: text(device.user_given_name) ?? text(device.name) ?? ieee,
      manufacturer: text(device.manufacturer),
      model: text(device.model),
      role: parseRole(device.device_type),
      power: parsePower(device.power_source),
      lqi: lqi === null ? null : Math.max(0, Math.min(255, Math.round(lqi))),
      rssi: rssi === null ? null : Math.round(rssi),
      lastSeenMs: parseZhaLastSeen(device.last_seen),
      available: device.available !== false,
      deviceId: text(device.device_reg_id, 64),
      areaId: text(device.area_id, 128),
    }];
  });
}
