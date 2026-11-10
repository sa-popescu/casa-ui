// The house's own Zigbee recovery helpers, when it has them.

import type { HaEntityRegistryEntry } from '../../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../../types/ha';
import { binaryHealth } from '../../systemSensors/binaryHealth';
import { pickPreferredSensor, pickSystemSensors } from '../../systemSensors/pickSystemSensors';
import { resolveTimestampMs } from '../../systemSensors/sensorEntityRead';
import { lastChangedOf } from './healthEntityRead';

export type ZigbeeRecovery = {
  coordinatorEntityId?: string;
  coordinatorHealth: 'ok' | 'problem' | 'unknown';
  coordinatorSinceMs?: number;
  lastResetEntityId?: string;
  lastResetMs?: number;
};

/**
 * A binary sensor that says whether the Zigbee coordinator is down and a
 * date helper holding its last automatic reset, found by what they are
 * called (../../systemSensors), never by a fixed entity id. Null when the house
 * has neither.
 */
export function buildZigbeeRecovery(
  states: HaEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[] = [],
): ZigbeeRecovery | null {
  const matches = pickSystemSensors(states, entityRegistry).filter(
    (match) => match.kind === 'zigbeeCoordinator' || match.kind === 'zigbeeLastReset',
  );
  const coordinator = pickPreferredSensor(matches, 'zigbeeCoordinator');
  const lastReset = pickPreferredSensor(matches, 'zigbeeLastReset');
  if (!coordinator && !lastReset) return null;
  return {
    coordinatorEntityId: coordinator?.entityId,
    coordinatorHealth: coordinator ? binaryHealth(coordinator) : 'unknown',
    coordinatorSinceMs: coordinator ? lastChangedOf(coordinator.entity) : undefined,
    lastResetEntityId: lastReset?.entityId,
    lastResetMs: lastReset ? resolveTimestampMs(lastReset.entity) ?? undefined : undefined,
  };
}
