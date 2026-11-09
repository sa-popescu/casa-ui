// Which entity means "an automation is holding this light off". Home
// Assistant records that nowhere, so it is named by the user and kept in
// Casa UI's own shared configuration document, next to the property
// grouping — never in the entity, device or area registries.
//
// This hook reads those bindings for the lights of the room shown, keeps a
// second hand running while a held light reports a remaining time, and lists
// the entities a lockout picker can offer.
import React from 'react';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { useLightLockouts } from '../../hooks/useLightLockouts';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import { LOCKOUT_HOLD_DOMAINS, LOCKOUT_TIMER_DOMAINS } from '../../services/lightLockouts';
import type { HaEntityStateMap } from '../../types/ha';
import {
  describeLightLockout,
  hasRunningLockoutTimer as hasRunningTimer,
  resolveRoomLightLockouts,
  selectEntityIdsInDomains,
} from './roomLockoutModel';
import type { RoomsCallApi } from './roomsTypes';

export function useRoomLightLockouts({
  haConnected,
  canManageRooms,
  onCallApi,
  effectiveHaAreas,
  haStates,
  lightEntityIds,
  activeRoomAreaId,
  rt,
}: {
  haConnected: boolean;
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  effectiveHaAreas: HaArea[];
  haStates: HaEntityStateMap;
  // The lights the room shows.
  lightEntityIds: string[];
  activeRoomAreaId: string | null;
  rt: RoomsTranslator;
}) {
  const lockoutKnownAreaIds = React.useMemo(
    () => effectiveHaAreas.map((area) => area.area_id),
    [effectiveHaAreas],
  );
  const lockoutKnownEntityIds = React.useMemo(() => Object.keys(haStates), [haStates]);
  const {
    config: lightLockoutConfig,
    saveState: lightLockoutSaveState,
    setLightBinding: setLightLockoutBinding,
    setRoomBinding: setRoomLockoutBinding,
  } = useLightLockouts({
    haConnected,
    canManage: canManageRooms,
    callApi: onCallApi,
    knownAreaIds: lockoutKnownAreaIds,
    knownEntityIds: lockoutKnownEntityIds,
  });

  // The binding in effect for each light in this room, without the clock in the
  // dependency list: the remaining time is read at render, so a running timer
  // does not re-run this memo once a second.
  const lockoutByLightEntityId = React.useMemo(
    () => resolveRoomLightLockouts(lightEntityIds, lightLockoutConfig, activeRoomAreaId, haStates),
    [activeRoomAreaId, haStates, lightLockoutConfig, lightEntityIds],
  );

  const hasRunningLockoutTimer = React.useMemo(
    () => hasRunningTimer(lockoutByLightEntityId, haStates),
    [haStates, lockoutByLightEntityId],
  );
  const [lockoutClockMs, setLockoutClockMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!hasRunningLockoutTimer) {
      return undefined;
    }
    const intervalId = window.setInterval(() => setLockoutClockMs(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [hasRunningLockoutTimer]);

  // Only domains whose state can express "held" are offered, so the picker
  // stays a list a person can read rather than every entity in the house.
  const lockoutHoldCandidateIds = React.useMemo(
    () => selectEntityIdsInDomains(haStates, LOCKOUT_HOLD_DOMAINS),
    [haStates],
  );
  const lockoutTimerCandidateIds = React.useMemo(
    () => selectEntityIdsInDomains(haStates, LOCKOUT_TIMER_DOMAINS),
    [haStates],
  );

  const resolveLightLockoutLabel = React.useCallback(
    (entityId: string) => describeLightLockout(lockoutByLightEntityId[entityId], haStates, lockoutClockMs, rt),
    [haStates, lockoutByLightEntityId, lockoutClockMs, rt],
  );

  return {
    lightLockoutConfig,
    lightLockoutSaveState,
    setLightLockoutBinding,
    setRoomLockoutBinding,
    lockoutHoldCandidateIds,
    lockoutTimerCandidateIds,
    resolveLightLockoutLabel,
  };
}

export type RoomLightLockouts = ReturnType<typeof useRoomLightLockouts>;
