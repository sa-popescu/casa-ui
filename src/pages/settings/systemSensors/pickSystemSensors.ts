// Collects every system sensor of a house, best first, and picks the
// preferred one of a kind.

import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { classifySystemSensor } from './classifySystemSensor';
import { scoreSystemSensor } from './scoreSystemSensor';
import type { SystemSensorKind, SystemSensorMatch } from './systemSensorKinds';

export function compareMatches(first: SystemSensorMatch, second: SystemSensorMatch) {
  // Shorter ids win ties: the root disk or the plain "Memory use" is usually
  // the base name, and mount points or interfaces are appended to it.
  return (
    second.score - first.score ||
    first.entityId.length - second.entityId.length ||
    first.entityId.localeCompare(second.entityId)
  );
}

export function pickSystemSensors(
  haStates: HaEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[] = [],
): SystemSensorMatch[] {
  const platformByEntity = new Map<string, string>();
  entityRegistry.forEach((entry) => {
    if (entry.platform) {
      platformByEntity.set(entry.entityId, entry.platform);
    }
  });
  const matches: SystemSensorMatch[] = [];
  Object.entries(haStates).forEach(([entityId, entity]) => {
    const platform = platformByEntity.get(entityId);
    const kind = classifySystemSensor(entityId, entity, platform);
    if (kind) {
      matches.push({ entityId, entity, kind, platform, score: scoreSystemSensor(entityId, entity, kind, platform) });
    }
  });
  return matches.sort(compareMatches);
}

export function pickPreferredSensor(matches: SystemSensorMatch[], kind: SystemSensorKind): SystemSensorMatch | null {
  return matches.filter((match) => match.kind === kind).sort(compareMatches)[0] ?? null;
}
