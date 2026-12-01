import type { TranslationKey } from '../../i18n/translations';
import type { HaEntityState } from '../../types/ha';
import { formatMoment, readTimestampMs } from './detailTime';
import { humanizeOption } from './optionLabels';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export type SensorFormatContext = {
  t?: Translate;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate?: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;
  now?: number;
};

// A reading split for display: the value large, the unit beside it.
export type SensorReading = { value: string; unit?: string; numeric?: number };

// What "on" and "off" mean for each binary sensor class, as [on, off].
const BINARY_LABELS: Record<string, [TranslationKey, TranslationKey]> = {
  door: ['compact.state.open', 'compact.state.closed'],
  window: ['compact.state.open', 'compact.state.closed'],
  opening: ['compact.state.open', 'compact.state.closed'],
  garage_door: ['compact.state.open', 'compact.state.closed'],
  smoke: ['compact.state.detected', 'compact.state.clear'],
  gas: ['compact.state.detected', 'compact.state.clear'],
  carbon_monoxide: ['compact.state.detected', 'compact.state.clear'],
  moisture: ['compact.state.detected', 'compact.state.clear'],
  problem: ['compact.state.detected', 'compact.state.clear'],
  safety: ['compact.state.detected', 'compact.state.clear'],
  tamper: ['compact.state.detected', 'compact.state.clear'],
  vibration: ['compact.state.detected', 'compact.state.clear'],
  sound: ['compact.state.detected', 'compact.state.clear'],
  heat: ['compact.state.detected', 'compact.state.clear'],
  cold: ['compact.state.detected', 'compact.state.clear'],
  motion: ['compact.state.motion', 'compact.state.noMotion'],
  occupancy: ['compact.state.motion', 'compact.state.noMotion'],
  presence: ['compact.state.motion', 'compact.state.noMotion'],
  lock: ['compact.state.unlocked', 'compact.state.locked'],
  battery: ['detailDevices.binary.batteryLow', 'detailDevices.binary.batteryNormal'],
  battery_charging: ['detailDevices.binary.charging', 'detailDevices.binary.notCharging'],
  connectivity: ['detailDevices.binary.connected', 'detailDevices.binary.disconnected'],
  plug: ['detailDevices.binary.pluggedIn', 'detailDevices.binary.unplugged'],
  power: ['detailDevices.binary.pluggedIn', 'detailDevices.binary.unplugged'],
  running: ['detailDevices.binary.running', 'detailDevices.binary.notRunning'],
  moving: ['detailDevices.binary.moving', 'detailDevices.binary.still'],
  light: ['detailDevices.binary.light', 'detailDevices.binary.noLight'],
  update: ['detailDevices.binary.updateAvailable', 'detailDevices.binary.upToDate'],
};

// Binary sensors whose "on" is something to look at.
const ALERTING_BINARY_CLASSES = new Set(['smoke', 'gas', 'carbon_monoxide', 'moisture', 'problem', 'safety', 'tamper', 'battery']);

export function binarySensorLabel(deviceClass: string | undefined, isOn: boolean, t: Translate): string {
  const pair = deviceClass ? BINARY_LABELS[deviceClass] : undefined;
  if (pair) return t(isOn ? pair[0] : pair[1]);
  return t(isOn ? 'compact.state.on' : 'compact.state.off');
}

export function isAlertingBinarySensor(deviceClass: string | undefined, isOn: boolean): boolean {
  return isOn && Boolean(deviceClass && ALERTING_BINARY_CLASSES.has(deviceClass));
}

function stringAttribute(entity: HaEntityState | undefined, key: string): string | undefined {
  const raw = entity?.rawAttributes?.[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

// Enough digits to be useful and no more: a temperature to a tenth, a
// percentage whole, a small energy reading to hundredths.
export function sensorFractionDigits(deviceClass: string | undefined, unit: string | undefined, value: number): number {
  if (unit === '%') return 0;
  switch (deviceClass) {
    case 'temperature':
      return 1;
    case 'humidity':
    case 'battery':
    case 'illuminance':
    case 'signal_strength':
      return 0;
    case 'energy':
      return Math.abs(value) >= 100 ? 1 : 2;
    default:
      break;
  }
  const magnitude = Math.abs(value);
  if (magnitude >= 100) return 0;
  if (magnitude >= 10) return 1;
  return 2;
}

function numericValue(entity: HaEntityState): number | undefined {
  if (typeof entity.numericValue === 'number' && Number.isFinite(entity.numericValue)) return entity.numericValue;
  const trimmed = entity.state.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// A sensor's state as a person reads it: a number with its unit, a time for a
// timestamp, a word for an enum, and "Open" or "Detected" for a binary sensor.
// A contract, meter or invoice number is digits, not a quantity: no unit, no
// device or state class, and long enough that no count looks like it (or it
// starts with a zero). It is shown as written, "8001316650", never grouped
// into "8.001.316.650".
const IDENTIFIER_MIN_DIGITS = 7;
export function isIdentifierState(entity: HaEntityState, deviceClass: string | undefined, unit: string | undefined): boolean {
  if (unit || deviceClass || stringAttribute(entity, 'state_class')) return false;
  const state = typeof entity.state === 'string' ? entity.state.trim() : '';
  if (!/^\d+$/.test(state)) return false;
  return state.length >= IDENTIFIER_MIN_DIGITS || (state.length > 1 && state.startsWith('0'));
}

export function describeSensorReading(
  entityId: string,
  entity: HaEntityState,
  context: SensorFormatContext,
): SensorReading {
  const deviceClass = stringAttribute(entity, 'device_class');
  if (entityId.startsWith('binary_sensor.')) {
    const isOn = entity.state === 'on';
    return { value: context.t ? binarySensorLabel(deviceClass, isOn, context.t) : entity.state };
  }

  if ((deviceClass === 'timestamp' || deviceClass === 'date') && context.formatDate) {
    const timestamp = readTimestampMs(entity.state);
    if (timestamp !== undefined) {
      const value = deviceClass === 'date'
        ? context.formatDate(timestamp, { day: 'numeric', month: 'short', year: 'numeric' })
        : formatMoment(timestamp, context.now ?? Date.now(), context.formatDate);
      return { value };
    }
  }

  if (deviceClass === 'enum') return { value: humanizeOption(entity.state) };

  const unit = entity.unit ?? stringAttribute(entity, 'unit_of_measurement');
  if (isIdentifierState(entity, deviceClass, unit)) return { value: entity.state.trim() };
  const numeric = numericValue(entity);
  if (numeric !== undefined) {
    return {
      value: context.formatNumber(numeric, { maximumFractionDigits: sensorFractionDigits(deviceClass, unit, numeric) }),
      unit: unit || undefined,
      numeric,
    };
  }
  return { value: entity.stateLabel ?? humanizeOption(entity.state) };
}

// "23,5 °C", "41%": the unit follows the value with a space, except a percent.
export function joinReading(reading: SensorReading): string {
  if (!reading.unit) return reading.value;
  return reading.unit === '%' ? `${reading.value}%` : `${reading.value} ${reading.unit}`;
}
