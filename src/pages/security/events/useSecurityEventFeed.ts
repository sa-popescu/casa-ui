/**
 * The rows of the Events section: which entities the logbook is asked about
 * (the alarm, the locks, the visible sensors), the request itself, and the
 * answer turned into rows.
 */
import { useMemo } from 'react';
import type { HaApiCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useSecurityEvents } from '../../../hooks/useSecurityEvents';
import { buildSecurityEventRows, selectSecurityEventEntityIds } from '../../../services/securityEvents';
import type { HaEntityStateMap } from '../../../types/ha';
import { UI_FLAGS } from '../page/securityPageFlags';

export function useSecurityEventFeed({
  haConnected,
  haStates,
  onCallApi,
  selectedAlarmEntityId,
  selectedSensorEntityIds,
}: {
  haConnected: boolean;
  haStates: HaEntityStateMap;
  onCallApi: HaApiCaller | undefined;
  selectedAlarmEntityId: string | undefined;
  selectedSensorEntityIds: string[];
}) {
  const lockEntityIds = useMemo(
    () => Object.keys(haStates).filter((entityId) => entityId.startsWith('lock.')).sort(),
    [haStates],
  );
  const eventEntityIds = useMemo(
    () => selectSecurityEventEntityIds({
      alarmEntityId: selectedAlarmEntityId,
      lockEntityIds,
      sensorEntityIds: selectedSensorEntityIds,
    }),
    [lockEntityIds, selectedAlarmEntityId, selectedSensorEntityIds],
  );
  const eventStateSignature = eventEntityIds.map((entityId) => `${haStates[entityId]?.state ?? ''}`).join('|');
  const securityEvents = useSecurityEvents({
    enabled: UI_FLAGS.showEventFeed && haConnected,
    onCallApi,
    entityIds: eventEntityIds,
    stateSignature: eventStateSignature,
  });
  const securityEventRows = useMemo(
    () => buildSecurityEventRows(securityEvents.events, { entityIds: eventEntityIds, states: haStates }),
    [eventEntityIds, haStates, securityEvents.events],
  );

  return { status: securityEvents.status, rows: securityEventRows };
}
