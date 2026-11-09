// Questions the Rooms page asks of one entity's state: is it on, is it playing,
// does it signal a security alert, what number does it report, and could it be
// a room's temperature or humidity sensor.
import type { HaEntityState } from '../../types/ha';
import { toFiniteNumber } from '../../utils/values';

export function isSecurityAlertEntity(entityId: string, entity?: HaEntityState) {
  const domain = entityId.split('.')[0];
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const deviceClass = `${entity?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  const name = `${entity?.rawAttributes?.friendly_name ?? entityId}`.toLowerCase();
  const isSecuritySignal =
    domain === 'alarm_control_panel' ||
    ['motion', 'occupancy', 'presence', 'problem', 'safety', 'tamper'].includes(deviceClass) ||
    ['allarme', 'motion', 'movimento', 'occupancy', 'presenza', 'tamper'].some((token) => name.includes(token));

  if (!isSecuritySignal) {
    return false;
  }
  return ['on', 'open', 'detected', 'active', 'triggered', 'problem', 'unlocked'].includes(state);
}

export function isAreaSensorEntityCandidate(entityId: string, state: HaEntityState | undefined, kind: 'temperature' | 'humidity') {
  const domain = entityId.split('.')[0];
  if (domain !== 'sensor') {
    return false;
  }
  const deviceClass = `${state?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  const unit = `${state?.unit ?? state?.rawAttributes?.unit_of_measurement ?? ''}`.trim().toLowerCase();
  const normalizedEntityId = entityId.toLowerCase();
  if (kind === 'temperature') {
    return deviceClass === 'temperature' || ['c', 'f', '°c', '°f'].includes(unit) || normalizedEntityId.includes('temperature');
  }
  return deviceClass === 'humidity' || unit === '%' || normalizedEntityId.includes('humidity');
}

export function isEntityOn(entityId: string, entity?: HaEntityState) {
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const domain = entityId.split('.')[0];
  if (domain === 'media_player') {
    return !['off', 'idle', 'standby', 'unavailable', 'unknown'].includes(state);
  }
  if (domain === 'lock') {
    return state === 'unlocked' || state === 'open';
  }
  if (typeof entity?.toggleOn === 'boolean') {
    return entity.toggleOn;
  }
  return ['on', 'open', 'unlocked', 'playing', 'heat', 'cool'].includes(state);
}

export function isMediaEntityPlaying(entity?: HaEntityState) {
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const stateLabel = `${entity?.stateLabel ?? ''}`.trim().toLowerCase();
  return state === 'playing' || state === 'on' || stateLabel.includes('playing') || stateLabel.includes('riprodu');
}

export function getEntityNumericValue(entity?: HaEntityState) {
  return (
    toFiniteNumber(entity?.numericValue) ??
    toFiniteNumber(entity?.currentValue) ??
    toFiniteNumber(entity?.targetValue) ??
    toFiniteNumber(entity?.state)
  );
}
