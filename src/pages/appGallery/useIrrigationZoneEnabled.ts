// Whether each zone was last switched on from here, by zone id. It is what
// the pages fall back on while Home Assistant reports nothing for a zone, and
// it follows the stored zones as they are added and removed.

import React from 'react';
import type { IrrigationZone } from '../../components/apps/irrigation/irrigationWorkspaceTypes';

export function useIrrigationZoneEnabled(configuredZones: IrrigationZone[]) {
  const [zoneEnabled, setZoneEnabled] = React.useState<Record<string, boolean>>(() =>
    Object.fromEntries(configuredZones.map((zone) => [zone.id, Boolean(zone.enabled)])),
  );

  React.useEffect(() => {
    setZoneEnabled((current) => {
      const next: Record<string, boolean> = {};
      configuredZones.forEach((zone) => {
        next[zone.id] = Object.prototype.hasOwnProperty.call(current, zone.id)
          ? Boolean(current[zone.id])
          : Boolean(zone.enabled);
      });
      return next;
    });
  }, [configuredZones]);

  return { zoneEnabled, setZoneEnabled };
}
