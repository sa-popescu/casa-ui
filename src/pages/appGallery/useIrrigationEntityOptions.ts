// The entities the settings pages offer for each field, by domain: binary
// sensors for rain, weather entities, sensors, and what can open a zone.

import React from 'react';

export function useIrrigationEntityOptions(haEntityIds: string[]) {
  const sortedEntityIds = React.useMemo(
    () => [...haEntityIds].sort((first, second) => first.localeCompare(second)),
    [haEntityIds],
  );
  const binarySensorOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('binary_sensor.')),
    [sortedEntityIds],
  );
  const weatherOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('weather.')),
    [sortedEntityIds],
  );
  const sensorOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('sensor.')),
    [sortedEntityIds],
  );
  const zoneEntityOptions = React.useMemo(
    () =>
      sortedEntityIds.filter(
        (entityId) =>
          entityId.startsWith('switch.') ||
          entityId.startsWith('input_boolean.') ||
          entityId.startsWith('valve.'),
      ),
    [sortedEntityIds],
  );

  return { binarySensorOptions, weatherOptions, sensorOptions, zoneEntityOptions };
}
