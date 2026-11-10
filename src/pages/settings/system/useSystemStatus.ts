// The installation's state as the System page and the hub read it: the
// classified host sensors, their readings and tones, the update entities and
// the Home Assistant versions.

import { useMemo } from 'react';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { findHomeAssistantVersions } from '../systemSensors/homeAssistantVersions';
import { pickSystemSensors } from '../systemSensors/pickSystemSensors';
import { REFRESHABLE_SYSTEM_KINDS, type SystemSensorMatch } from '../systemSensors/systemSensorKinds';
import {
  pickSystemReadings,
  readSystemVitals,
  type SystemReadings,
  type SystemVitals,
} from './systemReadingsModel';
import { collectUpdateEntities, type UpdateEntityMatch } from './updateEntitiesModel';

export type SystemStatus = {
  systemSensors: SystemSensorMatch[];
  readings: SystemReadings;
  vitals: SystemVitals;
  updateEntities: UpdateEntityMatch[];
  availableUpdates: UpdateEntityMatch[];
  haVersions: { core: string | null; os: string | null };
  systemEntityIds: string[];
};

export function useSystemStatus(
  haStates: HaEntityStateMap,
  haEntityRegistry: HaEntityRegistryEntry[],
): SystemStatus {
  // The registry is passed so a renamed System Monitor or ping entity is still
  // recognised by the integration that owns it.
  const systemSensors = useMemo(
    () => pickSystemSensors(haStates, haEntityRegistry),
    [haEntityRegistry, haStates],
  );
  const updateEntities = useMemo(() => collectUpdateEntities(haStates), [haStates]);
  const availableUpdates = updateEntities.filter((entry) => entry.available);
  const haVersions = useMemo(() => findHomeAssistantVersions(haStates), [haStates]);
  const readings = pickSystemReadings(systemSensors);

  // Only what "Refresh sensors" may poll without side effects: polling a
  // speed test would run a whole test, see REFRESHABLE_SYSTEM_KINDS.
  const systemEntityIds = systemSensors
    .filter((entry) => REFRESHABLE_SYSTEM_KINDS.has(entry.kind))
    .map((entry) => entry.entityId);

  return {
    systemSensors,
    readings,
    vitals: readSystemVitals(readings),
    updateEntities,
    availableUpdates,
    haVersions,
    systemEntityIds,
  };
}
