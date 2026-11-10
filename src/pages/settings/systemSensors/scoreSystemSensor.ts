// Ranks the entities that claim the same kind, so the host's own sensor wins
// over a phone's, a container's or a router's look-alike.

import type { HaEntityState } from '../../../types/ha';
import { isUsableState } from './sensorEntityRead';
import { buildWords, text } from './sensorText';
import { HOST_KINDS, type SystemSensorKind } from './systemSensorKinds';

/**
 * Ranks entities that claim the same kind. The score only compares entities
 * within one kind, so the absolute numbers mean nothing on their own.
 */
export function scoreSystemSensor(
  entityId: string,
  entity: HaEntityState,
  kind: SystemSensorKind,
  platform?: string,
): number {
  const id = entityId.toLowerCase();
  const objectId = id.slice(id.indexOf('.') + 1);
  const plat = (platform ?? '').toLowerCase();
  const words = buildWords(objectId, text(entity.rawAttributes?.friendly_name));
  let score = 0;

  if (!isUsableState(entity)) {
    score -= 200;
  }
  const isSystemMonitor = id.startsWith('sensor.system_monitor_') || plat === 'systemmonitor';
  if (HOST_KINDS.has(kind) && isSystemMonitor) {
    score += 100;
  }
  if (plat === 'mobile_app') {
    // A phone reports its own addresses and hardware, not the server's.
    score -= 80;
  }

  switch (kind) {
    case 'ipAddress': {
      if (plat === 'local_ip' || objectId === 'local_ip') {
        score += 120;
      } else if (isSystemMonitor) {
        score += 60;
      }
      if (words.has('wifi', 'wi fi', 'wlan')) {
        score -= 30;
      }
      // Loopback and container bridges have addresses nobody can reach.
      if (words.has('lo') || words.contains('docker', 'veth', 'hassio')) {
        score -= 40;
      }
      if (text(entity.state).includes(':')) {
        score -= 20;
      }
      break;
    }
    case 'publicIp': {
      if (plat === 'dnsip' || plat === 'upnp' || words.has('router', 'myip')) {
        score += 40;
      }
      break;
    }
    case 'latency': {
      if (plat === 'ping' || words.has('round trip')) {
        score += 100;
      }
      if (words.has('average', 'avg', 'mean', 'medie', 'media', 'moyen', 'moyenne')) {
        score += 40;
      }
      break;
    }
    case 'backupTimestamp': {
      if (words.has('last successful', 'ultimul reusit', 'ultimo riuscito', 'dernier reussi') || id.includes('last_successful')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
        score += 100;
      } else if (words.has('last', 'ultimo', 'ultimul', 'ultima', 'dernier', 'derniere')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
        score += 20;
      }
      if (words.has('attempted', 'incercat', 'tentato', 'tentee')) {
        score -= 40;
      }
      if (plat === 'backup') {
        score += 10;
      }
      break;
    }
    case 'networkIn':
    case 'networkOut': {
      // Virtual interfaces carry container traffic, not the house's.
      if (words.has('lo') || words.contains('docker', 'veth', 'hassio')) {
        score -= 60;
      }
      break;
    }
    case 'uptime': {
      // Routers and plugs report their own uptime; the host's boot time or
      // Home Assistant's start time is the one this page is about.
      if (plat === 'uptime' || objectId === 'uptime' || words.has('last boot')) {
        score += 50;
      }
      break;
    }
    case 'internetConnection': {
      if (plat === 'ping') {
        score += 20;
      }
      break;
    }
    default:
      break;
  }
  return score;
}
