import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../../types/ha';
import {
  buildVacuumDeviceSnapshot,
  buildVacuumRelatedEntity,
  type VacuumDeviceInfo,
  type VacuumRelatedEntityInfo,
} from '../../widgets/vacuumDeviceModel';

/**
 * A vacuum and the other entities of its device (battery, map, cleaned area),
 * read together so its card and detail show one set of readings.
 */
export function buildVacuumDeviceContext({
  vacuumEntityId,
  haStates,
  entityRegistry,
  deviceRegistry,
  haUrl,
}: {
  vacuumEntityId: string;
  haStates: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  haUrl: string;
}) {
  const normalizedEntityId = vacuumEntityId.trim();
  const mainEntity = haStates[normalizedEntityId] ?? haStates[normalizedEntityId.toLowerCase()];
  const registryByEntityId = new Map(entityRegistry.map((entry) => [entry.entityId.toLowerCase(), entry]));
  const mainRegistryEntry = registryByEntityId.get(normalizedEntityId.toLowerCase());
  const deviceId = mainRegistryEntry?.deviceId;
  const relatedRegistryEntries = deviceId
    ? entityRegistry.filter(
        (entry) =>
          entry.deviceId === deviceId &&
          entry.entityId.toLowerCase() !== normalizedEntityId.toLowerCase() &&
          !entry.disabledBy &&
          !entry.hiddenBy,
      )
    : [];
  const relatedIds = relatedRegistryEntries.map((entry) => entry.entityId);
  const relatedEntities = relatedIds
    .map((entityId) => {
      const entity = haStates[entityId] ?? haStates[entityId.toLowerCase()];
      if (!entity) return null;
      const registryEntry = registryByEntityId.get(entityId.toLowerCase());
      return buildVacuumRelatedEntity(entityId, entity, registryEntry, haUrl);
    })
    .filter((entry): entry is VacuumRelatedEntityInfo => entry !== null);
  const snapshot = buildVacuumDeviceSnapshot({
    vacuumEntity: mainEntity,
    relatedEntities,
    haUrl,
  });
  const deviceEntry = deviceId ? deviceRegistry.find((entry) => entry.id === deviceId) : undefined;
  const deviceInfo: VacuumDeviceInfo | undefined = deviceEntry
    ? {
        id: deviceEntry.id,
        name: deviceEntry.nameByUser ?? deviceEntry.name,
        manufacturer: deviceEntry.manufacturer,
        model: deviceEntry.model,
        swVersion: deviceEntry.swVersion,
        hwVersion: deviceEntry.hwVersion,
        areaId: deviceEntry.areaId ?? mainRegistryEntry?.areaId,
        configurationUrl: deviceEntry.configurationUrl,
      }
    : undefined;

  return {
    mainEntity,
    snapshot,
    deviceInfo,
    relatedEntities,
    registryOptions: mainRegistryEntry?.options,
  };
}
