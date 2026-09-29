import { isEntityUnavailable } from './entityAvailability';

/**
 * How the security page reads a perimeter binary sensor.
 *
 * A binary sensor only says on or off; what that means depends on what the
 * sensor is. "Open" is right for a door and wrong for a smoke detector, and a
 * sensor Home Assistant cannot reach must never look like a closed door, since
 * that is the one reading a person trusts without looking twice.
 */

export type SecuritySensorKind =
  | 'door'
  | 'window'
  | 'motion'
  | 'smoke'
  | 'gas'
  | 'carbonMonoxide'
  | 'heat'
  | 'moisture'
  | 'generic';

export type SecuritySensorCondition = 'unavailable' | 'active' | 'inactive';

export type SecuritySensorTone = 'danger' | 'success' | 'neutral';

export type SecuritySensorLabelKey =
  | 'security.sensors.unavailable'
  | 'security.sensors.open'
  | 'security.sensors.closed'
  | 'security.sensors.motion'
  | 'security.sensors.still'
  | 'security.sensors.smoke'
  | 'security.sensors.gas'
  | 'security.sensors.carbonMonoxide'
  | 'security.sensors.heat'
  | 'security.sensors.clear'
  | 'security.sensors.wet'
  | 'security.sensors.dry'
  | 'security.sensors.active'
  | 'security.sensors.inactive';

export type SecuritySensorStatus = {
  kind: SecuritySensorKind;
  condition: SecuritySensorCondition;
  tone: SecuritySensorTone;
  labelKey: SecuritySensorLabelKey;
};

type LiveSensorEntity = {
  state?: unknown;
  rawAttributes?: Record<string, unknown> | null;
} | null | undefined;

// `lock` and `opening` report open and closed exactly like a door, so they read
// the same. `co` is not a Home Assistant class, but older configurations of this
// page listed it, so it keeps working next to the real `carbon_monoxide`.
const KIND_BY_DEVICE_CLASS: Readonly<Record<string, SecuritySensorKind>> = {
  door: 'door',
  garage_door: 'door',
  opening: 'door',
  lock: 'door',
  window: 'window',
  motion: 'motion',
  occupancy: 'motion',
  presence: 'motion',
  smoke: 'smoke',
  gas: 'gas',
  carbon_monoxide: 'carbonMonoxide',
  co: 'carbonMonoxide',
  heat: 'heat',
  moisture: 'moisture',
};

// Only consulted when the integration declares no device class. The Italian
// words match entity ids that Home Assistant builds from Italian device names.
const KIND_NAME_KEYWORDS: ReadonlyArray<readonly [SecuritySensorKind, readonly string[]]> = [
  ['door', ['door', 'porta', 'garage', 'gate', 'cancello']],
  ['window', ['window', 'finestra']],
  ['motion', ['motion', 'pir', 'presence', 'occupancy', 'movimento', 'presenza']],
  ['smoke', ['smoke', 'fumo']],
  ['gas', ['gas']],
  ['moisture', ['moisture', 'leak', 'flood', 'allagamento']],
];

// Each detector names what it found; a quiet one reads "OK" rather than a
// "closed" that means nothing for smoke or water.
const LABEL_KEYS: Readonly<Record<SecuritySensorKind, { active: SecuritySensorLabelKey; inactive: SecuritySensorLabelKey }>> = {
  door: { active: 'security.sensors.open', inactive: 'security.sensors.closed' },
  window: { active: 'security.sensors.open', inactive: 'security.sensors.closed' },
  motion: { active: 'security.sensors.motion', inactive: 'security.sensors.still' },
  smoke: { active: 'security.sensors.smoke', inactive: 'security.sensors.clear' },
  gas: { active: 'security.sensors.gas', inactive: 'security.sensors.clear' },
  carbonMonoxide: { active: 'security.sensors.carbonMonoxide', inactive: 'security.sensors.clear' },
  heat: { active: 'security.sensors.heat', inactive: 'security.sensors.clear' },
  moisture: { active: 'security.sensors.wet', inactive: 'security.sensors.dry' },
  generic: { active: 'security.sensors.active', inactive: 'security.sensors.inactive' },
};

const ACTIVE_STATES: ReadonlySet<string> = new Set(['on', 'open', 'detected', 'true']);
const INACTIVE_STATES: ReadonlySet<string> = new Set(['off', 'closed', 'clear', 'false']);

function readDeviceClass(liveEntity: LiveSensorEntity): string {
  const raw = liveEntity?.rawAttributes?.device_class;
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function resolveSecuritySensorKind(entityId: string, liveEntity: LiveSensorEntity): SecuritySensorKind {
  const deviceClass = readDeviceClass(liveEntity);
  // A declared class is the integration saying what the sensor is, so it wins;
  // an unrecognised class means the name cannot be trusted to say more.
  if (deviceClass) return KIND_BY_DEVICE_CLASS[deviceClass] ?? 'generic';
  const token = entityId.toLowerCase();
  const match = KIND_NAME_KEYWORDS.find(([, keywords]) => keywords.some((keyword) => token.includes(keyword)));
  return match ? match[0] : 'generic';
}

/**
 * Only an explicit off reading counts as inactive. A state that is missing,
 * unavailable, unknown or simply unexpected is reported as unavailable, because
 * guessing "closed" is exactly the mistake this page must not make.
 */
export function resolveSecuritySensorCondition(entityId: string, state: unknown): SecuritySensorCondition {
  if (typeof state !== 'string') return 'unavailable';
  if (isEntityUnavailable(entityId, state)) return 'unavailable';
  const normalized = state.trim().toLowerCase();
  if (ACTIVE_STATES.has(normalized)) return 'active';
  if (INACTIVE_STATES.has(normalized)) return 'inactive';
  return 'unavailable';
}

export function resolveSecuritySensorStatus(entityId: string, liveEntity: LiveSensorEntity): SecuritySensorStatus {
  const kind = resolveSecuritySensorKind(entityId, liveEntity);
  const condition = resolveSecuritySensorCondition(entityId, liveEntity?.state);
  if (condition === 'unavailable') {
    return { kind, condition, tone: 'neutral', labelKey: 'security.sensors.unavailable' };
  }
  return {
    kind,
    condition,
    tone: condition === 'active' ? 'danger' : 'success',
    labelKey: LABEL_KEYS[kind][condition],
  };
}

/**
 * Unreachable sensors go first: a blind spot in the perimeter is the thing to
 * fix. The sort is stable, so every other sensor keeps the order it had.
 */
export function sortSecuritySensorsUnavailableFirst<T extends { status: SecuritySensorStatus }>(sensors: readonly T[]): T[] {
  return sensors
    .map((sensor, index) => ({ sensor, index }))
    .sort((left, right) => {
      const leftRank = left.sensor.status.condition === 'unavailable' ? 0 : 1;
      const rightRank = right.sensor.status.condition === 'unavailable' ? 0 : 1;
      return leftRank - rightRank || left.index - right.index;
    })
    .map(({ sensor }) => sensor);
}
