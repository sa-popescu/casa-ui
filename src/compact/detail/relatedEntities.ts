import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { isEntityUnavailable } from '../../services/entityAvailability';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import type { DetailReading, DetailToggle } from './DetailParts';
import { humanizeOption, optionLabel } from './optionLabels';
import { describeSensorReading, joinReading } from './sensorFormat';

const TOGGLE_DOMAINS = new Set(['switch', 'input_boolean', 'light', 'fan']);
const READING_DOMAINS = new Set(['sensor', 'binary_sensor']);
const SELECT_DOMAINS = new Set(['select', 'input_select']);
const NUMBER_DOMAINS = new Set(['number', 'input_number']);
const BUTTON_DOMAINS = new Set(['button', 'input_button']);
// Buttons that restart, update or blink a device are maintenance, not use.
const MAINTENANCE_BUTTON_CLASSES = new Set(['restart', 'update', 'identify']);
const MAX_READINGS = 6;
const MAX_SETTINGS = 6;

// The device's other controls that are not on/off: a mode to pick, a level to
// set, a button to press.
export type DetailSetting =
  | { kind: 'select'; entityId: string; label: string; value: string; options: Array<{ value: string; label: string }> }
  | { kind: 'number'; entityId: string; label: string; value: number; min: number; max: number; step: number; unit?: string }
  | { kind: 'button'; entityId: string; label: string };

export type RelatedEntities = {
  toggles: DetailToggle[];
  readings: DetailReading[];
  settings: DetailSetting[];
  // The device's battery, when a sibling sensor reports it.
  battery?: { entityId: string; level: number };
};

type RelatedInput = {
  entityId: string;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  states: MockEntityStateMap;
  format: (value: number, options?: Intl.NumberFormatOptions) => string;
  t?: (key: TranslationKey, params?: Record<string, string | number>) => string;
  formatDate?: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;
  now?: number;
  // Keeps and orders the toggles and settings that matter for this kind of
  // device (a camera's privacy and detection among dozens of options). It
  // runs before the settings are cut to a short list, so a wanted setting is
  // never lost behind unwanted ones.
  pick?: <T extends { entityId: string; label: string }>(items: T[]) => T[];
};

// "GreeAC Panel light" → "Panel light": the device's name is already the
// sheet's title, so it would only repeat on every row.
function withoutDeviceName(label: string, deviceName: string | undefined) {
  if (!deviceName) return label;
  const trimmed = label.startsWith(deviceName) ? label.slice(deviceName.length).trim() : label;
  return trimmed ? trimmed.charAt(0).toUpperCase() + trimmed.slice(1) : label;
}

function numberAttribute(entity: MockEntityState, key: string): number | undefined {
  const raw = entity.rawAttributes?.[key];
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

function optionList(entity: MockEntityState): string[] {
  const raw = entity.rawAttributes?.options;
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

function settingFor(
  domain: string,
  entry: HaEntityRegistryEntry,
  entity: MockEntityState,
  label: string,
  t: RelatedInput['t'],
): DetailSetting | null {
  if (SELECT_DOMAINS.has(domain)) {
    const options = optionList(entity);
    if (options.length < 2) return null;
    // Integration options are keys ("night_vision_auto"); a helper's are the
    // owner's own words and stay as written.
    const labelOf = domain !== 'select'
      ? (value: string) => value
      : t ? (value: string) => optionLabel(value, t) : humanizeOption;
    return { kind: 'select', entityId: entry.entityId, label, value: entity.state, options: options.map((value) => ({ value, label: labelOf(value) })) };
  }
  if (NUMBER_DOMAINS.has(domain)) {
    const value = typeof entity.numericValue === 'number' ? entity.numericValue : Number(entity.state);
    const min = numberAttribute(entity, 'min');
    const max = numberAttribute(entity, 'max');
    if (!Number.isFinite(value) || min === undefined || max === undefined || max <= min) return null;
    const unit = entity.rawAttributes?.unit_of_measurement;
    return {
      kind: 'number',
      entityId: entry.entityId,
      label,
      value,
      min,
      max,
      step: numberAttribute(entity, 'step') ?? 1,
      unit: typeof unit === 'string' && unit ? unit : undefined,
    };
  }
  if (BUTTON_DOMAINS.has(domain)) {
    // A configuration button (format the SD card, reboot) is one tap from
    // harm, so only the device's everyday buttons are offered here.
    if (entry.entityCategory) return null;
    if (MAINTENANCE_BUTTON_CLASSES.has(entry.deviceClass ?? '')) return null;
    return { kind: 'button', entityId: entry.entityId, label };
  }
  return null;
}

// The switches, settings and readings that belong to the same device as the
// one the sheet is about: the display light and X-Fan of an air conditioner,
// the mist level of a humidifier, the power draw of a plug. Hidden, disabled
// and diagnostic entities stay out.
export function findRelatedEntities({
  entityId,
  entityRegistry,
  deviceRegistry,
  states,
  format,
  t,
  formatDate,
  now,
  pick,
}: RelatedInput): RelatedEntities {
  const own = entityRegistry.find((entry) => entry.entityId === entityId);
  if (!own?.deviceId) return { toggles: [], readings: [], settings: [] };
  const device = deviceRegistry.find((entry) => entry.id === own.deviceId);
  const deviceName = device?.nameByUser || device?.name;

  const siblings = entityRegistry.filter(
    (entry) =>
      entry.deviceId === own.deviceId &&
      entry.entityId !== entityId &&
      !entry.disabledBy &&
      !entry.hiddenBy &&
      entry.entityCategory !== 'diagnostic',
  );

  const labelOf = (entry: HaEntityRegistryEntry) => {
    const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
    const raw = entry.name || (typeof friendly === 'string' ? friendly : undefined) || entry.originalName || entry.entityId;
    return withoutDeviceName(raw, deviceName);
  };

  const toggles: DetailToggle[] = [];
  const readings: DetailReading[] = [];
  const settings: DetailSetting[] = [];
  let battery: RelatedEntities['battery'];
  for (const entry of siblings) {
    const domain = entry.entityId.split('.')[0];
    const entity = states[entry.entityId];
    if (!entity || isEntityUnavailable(entry.entityId, entity.state)) continue;
    if (TOGGLE_DOMAINS.has(domain)) {
      toggles.push({ entityId: entry.entityId, label: labelOf(entry), isOn: entity.state === 'on' });
      continue;
    }
    if (READING_DOMAINS.has(domain)) {
      const reading = describeSensorReading(entry.entityId, entity, { t, formatNumber: format, formatDate, now });
      const deviceClass = entity.rawAttributes?.device_class ?? entry.deviceClass;
      if (domain === 'sensor' && deviceClass === 'battery' && reading.numeric !== undefined && !battery) {
        battery = { entityId: entry.entityId, level: reading.numeric };
      }
      if (readings.length < MAX_READINGS) {
        readings.push({ entityId: entry.entityId, label: labelOf(entry), value: joinReading(reading) });
      }
      continue;
    }
    const setting = settingFor(domain, entry, entity, labelOf(entry), t);
    if (setting) settings.push(setting);
  }
  return {
    toggles: pick ? pick(toggles) : toggles,
    readings,
    settings: (pick ? pick(settings) : settings).slice(0, MAX_SETTINGS),
    battery,
  };
}
