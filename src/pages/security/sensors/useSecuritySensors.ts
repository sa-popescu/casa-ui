/**
 * The sensors of the Security page: the ones Home Assistant has, the ones the
 * house chose to show, their readings, and the search that narrows the list.
 */
import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  resolveSecuritySensorStatus,
  sortSecuritySensorsUnavailableFirst,
} from '../../../services/securitySensorStatus';
import type { HaEntityStateMap } from '../../../types/ha';
import { isSecuritySensorEntity, resolveSensorFriendlyName } from './securitySensorModel';

export function useSecuritySensors({
  sensorEntityOptions,
  haStates,
  visibleSensorEntityIds,
}: {
  sensorEntityOptions: string[];
  haStates: HaEntityStateMap;
  visibleSensorEntityIds: string[] | null;
}) {
  const { locale } = useI18n();
  const [sensorSearchQuery, setSensorSearchQuery] = useState('');

  const availableSensorEntities = useMemo(
    () => (sensorEntityOptions.length > 0 ? [...new Set(sensorEntityOptions)] : Object.keys(haStates).filter((id) => id.startsWith('binary_sensor.'))).sort((a, b) => a.localeCompare(b, locale)),
    [haStates, sensorEntityOptions, locale],
  );

  const availableSecuritySensorEntities = useMemo(() => {
    const securityEntities = availableSensorEntities.filter((entityId) => isSecuritySensorEntity(entityId, haStates[entityId]));
    // Integrations without a device_class must remain usable: if classification
    // finds nothing, expose the binary sensors instead of rendering an empty page.
    return securityEntities.length > 0 ? securityEntities : availableSensorEntities;
  },
    [availableSensorEntities, haStates],
  );

  const selectedSensorEntityIds = useMemo(
    () => {
      if (visibleSensorEntityIds === null) return availableSecuritySensorEntities;
      const availableIds = new Set(availableSecuritySensorEntities);
      return visibleSensorEntityIds.filter((entityId) => availableIds.has(entityId));
    },
    [availableSecuritySensorEntities, visibleSensorEntityIds],
  );

  const sensors = useMemo(
    () => sortSecuritySensorsUnavailableFirst(selectedSensorEntityIds.map((entityId) => ({
      entityId,
      name: resolveSensorFriendlyName(entityId, haStates[entityId]),
      status: resolveSecuritySensorStatus(entityId, haStates[entityId]),
    }))),
    [selectedSensorEntityIds, haStates],
  );

  const filteredSensors = useMemo(() => {
    const q = sensorSearchQuery.trim().toLowerCase();
    if (!q) return sensors;
    return sensors.filter((s) => `${s.name}`.toLowerCase().includes(q) || `${s.entityId}`.toLowerCase().includes(q));
  }, [sensorSearchQuery, sensors]);

  const sensorSelectionOptions = useMemo(
    () =>
      availableSecuritySensorEntities.map((entityId) => ({
        entityId,
        name: resolveSensorFriendlyName(entityId, haStates[entityId]),
      })),
    [availableSecuritySensorEntities, haStates],
  );

  return {
    sensorSearchQuery,
    setSensorSearchQuery,
    availableSecuritySensorEntities,
    selectedSensorEntityIds,
    filteredSensors,
    sensorSelectionOptions,
  };
}
