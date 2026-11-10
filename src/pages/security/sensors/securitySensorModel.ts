/**
 * Which binary sensors belong on the Security page, and what a sensor is
 * called when Home Assistant gives it no friendly name.
 */
import type { HaEntityState } from '../../../types/ha';

// The perimeter is doors, windows, movement and presence, plus the detectors
// that raise an alarm on their own. A `problem` sensor reports a device fault,
// such as a camera that went down or a stale backup, which is not a perimeter
// event, and neither is a `safety` or `tamper` flag an integration raises.
const SECURITY_SENSOR_DEVICE_CLASSES = new Set([
  'door',
  'garage_door',
  'opening',
  'lock',
  'window',
  'motion',
  'presence',
  'occupancy',
  'smoke',
  'gas',
  // `co` is not a Home Assistant class; `carbon_monoxide` is the real one.
  'co',
  'carbon_monoxide',
  'heat',
  'moisture',
]);
const SECURITY_SENSOR_KEYWORDS = [
  'door',
  'window',
  'motion',
  'presence',
  'occupancy',
  'pir',
  'tamper',
  'smoke',
  'gas',
  'alarm',
  'allarme',
  'intrusion',
  'intrusione',
  'perimetro',
  'security',
  'sicurezza',
  'garage',
  'porta',
  'finestra',
];

export function resolveSensorFriendlyName(entityId: string, liveEntity: HaEntityState | undefined): string {
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  if (friendlyName) return friendlyName;
  return (entityId.split('.').pop() ?? entityId)
    .split('_')
    .map((w) => (w ? `${w.charAt(0).toUpperCase()}${w.slice(1)}` : w))
    .join(' ');
}

export function isSecuritySensorEntity(entityId: string, liveEntity: HaEntityState | undefined): boolean {
  const deviceClass = `${liveEntity?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  // A declared device class is the integration saying what the sensor is, so it
  // decides. The name is only a fallback for integrations that declare none.
  if (deviceClass) return SECURITY_SENSOR_DEVICE_CLASSES.has(deviceClass);
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  const token = `${entityId} ${friendlyName}`.toLowerCase();
  return SECURITY_SENSOR_KEYWORDS.some((keyword) => token.includes(keyword));
}
