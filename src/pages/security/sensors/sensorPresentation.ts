/**
 * How a sensor reading is drawn: the icon of the row, the icon of the state
 * pill, and the colours of each tone. The Events section reuses the tones and
 * the kind icons, so a door looks the same in both lists.
 */
import {
  Activity,
  AlertTriangle,
  Blinds,
  Check,
  CircleDot,
  CloudFog,
  DoorClosed,
  DoorOpen,
  Droplets,
  Flame,
  Footprints,
  Lock,
  ThermometerSun,
  Unlock,
  WifiOff,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import type { SecurityEventTone } from '../../../services/securityEvents';
import type { SecuritySensorKind, SecuritySensorStatus } from '../../../services/securitySensorStatus';

// The row icon says what the sensor is; a door also shows whether it is open.
export const SENSOR_KIND_ICONS: Readonly<Record<SecuritySensorKind, LucideIcon>> = {
  door: DoorClosed,
  window: Blinds,
  motion: Footprints,
  smoke: Flame,
  gas: Wind,
  carbonMonoxide: CloudFog,
  heat: ThermometerSun,
  moisture: Droplets,
  generic: CircleDot,
};

// The pill icon says what the reading is. The padlock belongs to doors and
// windows only; a quiet detector gets a plain check instead.
const SENSOR_STATE_ICONS: Readonly<Record<SecuritySensorKind, { active: LucideIcon; inactive: LucideIcon }>> = {
  door: { active: Unlock, inactive: Lock },
  window: { active: Unlock, inactive: Lock },
  motion: { active: Activity, inactive: Check },
  smoke: { active: AlertTriangle, inactive: Check },
  gas: { active: AlertTriangle, inactive: Check },
  carbonMonoxide: { active: AlertTriangle, inactive: Check },
  heat: { active: AlertTriangle, inactive: Check },
  moisture: { active: Droplets, inactive: Check },
  generic: { active: CircleDot, inactive: Check },
};

// The Events section has a `warning` tone the sensor list never uses, so the
// table is keyed by the wider of the two.
export const SENSOR_TONE_CLASSES: Readonly<Record<SecurityEventTone, { row: string; pill: string }>> = {
  danger: {
    row: 'border-[color:color-mix(in_srgb,var(--ui-danger)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)]',
    pill: 'border-[color:color-mix(in_srgb,var(--ui-danger)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_14%,transparent)] text-[color:var(--ui-danger)]',
  },
  success: {
    row: '',
    pill: 'border-[color:color-mix(in_srgb,var(--ui-success)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_14%,transparent)] text-[color:var(--ui-success)]',
  },
  warning: {
    row: '',
    pill: 'border-[color:color-mix(in_srgb,var(--ui-warning)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_14%,transparent)] text-[color:var(--ui-warning)]',
  },
  neutral: {
    row: '',
    pill: 'border-[color:var(--ui-tone-unavailable-border)] bg-[color:var(--ui-tone-unavailable-bg)] text-[color:var(--ui-tone-unavailable-text)]',
  },
};

export function resolveSensorRowIcon(status: SecuritySensorStatus): LucideIcon {
  if (status.kind === 'door' && status.condition === 'active') return DoorOpen;
  return SENSOR_KIND_ICONS[status.kind] ?? CircleDot;
}

export function resolveSensorStateIcon(status: SecuritySensorStatus): LucideIcon {
  if (status.condition === 'unavailable') return WifiOff;
  return SENSOR_STATE_ICONS[status.kind]?.[status.condition] ?? CircleDot;
}
