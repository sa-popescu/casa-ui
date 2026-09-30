import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { HaEntityStore } from '../../../services/haEntityStore';
import { normalizeAlarmState, type AlarmServiceName } from '../../../utils/alarmUtils';
import { toTrimmedString } from './mainBoardValueUtils';
import {
  ALARM_PENDING_TTL_MS,
  LOCK_PENDING_TTL_MS,
  normalizeLockState,
  resolveAlarmPendingState,
  resolveLockPendingTargetState,
  type AlarmPendingState,
  type LockPendingAction,
  type LockPendingState,
} from './securityCommandModel';

type TimeoutRegistry = { current: Record<string, number> };

function clearTimeoutForEntity(timeoutRef: TimeoutRegistry, entityId: string) {
  const timeoutId = timeoutRef.current[entityId];
  if (timeoutId === undefined) {
    return;
  }
  window.clearTimeout(timeoutId);
  delete timeoutRef.current[entityId];
}

function clearTimeoutRegistry(timeoutRef: TimeoutRegistry) {
  Object.values(timeoutRef.current).forEach((timeoutId) => window.clearTimeout(timeoutId));
  timeoutRef.current = {};
}

function removePendingEntities<TPendingEntry>(
  setPendingByEntity: Dispatch<SetStateAction<Record<string, TPendingEntry>>>,
  entityIds: string[],
) {
  if (entityIds.length === 0) {
    return;
  }
  setPendingByEntity((current) => {
    let changed = false;
    const next = { ...current };
    entityIds.forEach((entityId) => {
      if (!(entityId in next)) {
        return;
      }
      changed = true;
      delete next[entityId];
    });
    return changed ? next : current;
  });
}

function setEntityPendingWithExpiry<TPendingEntry>(
  entityId: string,
  entry: TPendingEntry,
  ttlMs: number,
  timeoutRef: TimeoutRegistry,
  setPendingByEntity: Dispatch<SetStateAction<Record<string, TPendingEntry>>>,
) {
  clearTimeoutForEntity(timeoutRef, entityId);
  setPendingByEntity((current) => ({
    ...current,
    [entityId]: entry,
  }));
  timeoutRef.current[entityId] = window.setTimeout(() => {
    setPendingByEntity((current) => {
      if (!(entityId in current)) {
        return current;
      }
      const next = { ...current };
      delete next[entityId];
      return next;
    });
    delete timeoutRef.current[entityId];
  }, ttlMs);
}

/**
 * A lock or an alarm panel with a command in flight: shown as locking,
 * arming or disarming until Home Assistant reports the state it asked for, or
 * until the command's time is up.
 */
export function useLockAlarmPending({
  store,
  isHaConnected,
}: {
  store: Pick<HaEntityStore, 'getRawSnapshot' | 'subscribeRaw'>;
  isHaConnected: boolean;
}) {
  const [lockPendingByEntity, setLockPendingByEntity] = useState<Record<string, LockPendingState>>({});
  const [alarmPendingByEntity, setAlarmPendingByEntity] = useState<Record<string, AlarmPendingState>>({});
  const lockPendingTimeoutRef = useRef<Record<string, number>>({});
  const alarmPendingTimeoutRef = useRef<Record<string, number>>({});

  const setLockPending = useCallback((entityId: string, action: LockPendingAction) => {
    const expiresAt = Date.now() + LOCK_PENDING_TTL_MS;
    const targetState = resolveLockPendingTargetState(action);
    setEntityPendingWithExpiry(
      entityId,
      { action, targetState, expiresAt },
      LOCK_PENDING_TTL_MS,
      lockPendingTimeoutRef,
      setLockPendingByEntity,
    );
  }, []);

  const setAlarmPending = useCallback((entityId: string, service: AlarmServiceName) => {
    const expiresAt = Date.now() + ALARM_PENDING_TTL_MS;
    const pendingState = resolveAlarmPendingState(service);
    setEntityPendingWithExpiry(
      entityId,
      { service, ...pendingState, expiresAt },
      ALARM_PENDING_TTL_MS,
      alarmPendingTimeoutRef,
      setAlarmPendingByEntity,
    );
  }, []);

  const clearLockPending = useCallback((entityId: string) => {
    removePendingEntities(setLockPendingByEntity, [entityId]);
    clearTimeoutForEntity(lockPendingTimeoutRef, entityId);
  }, []);

  const clearAlarmPending = useCallback((entityId: string) => {
    removePendingEntities(setAlarmPendingByEntity, [entityId]);
    clearTimeoutForEntity(alarmPendingTimeoutRef, entityId);
  }, []);

  // Ends the entries whose state Home Assistant has reported.
  const reconcile = () => {
    const haStates = store.getRawSnapshot();
    const resolvedLocks = Object.entries(lockPendingByEntity)
      .filter(([entityId, pending]) => {
        const liveEntity = haStates[entityId];
        if (!liveEntity) {
          return false;
        }
        const liveState = normalizeLockState(
          toTrimmedString(liveEntity.state) ?? toTrimmedString(liveEntity.stateLabel),
        );
        if (pending.targetState === 'locked') {
          return liveState === 'locked';
        }
        if (pending.targetState === 'open') {
          return liveState === 'open' || liveState === 'unlocked';
        }
        return liveState === 'unlocked' || liveState === 'open';
      })
      .map(([entityId]) => entityId);
    removePendingEntities(setLockPendingByEntity, resolvedLocks);
    resolvedLocks.forEach((entityId) => clearTimeoutForEntity(lockPendingTimeoutRef, entityId));

    const resolvedAlarms = Object.entries(alarmPendingByEntity)
      .filter(([entityId, pending]) => {
        const liveEntity = haStates[entityId];
        if (!liveEntity) {
          return false;
        }
        const liveState = normalizeAlarmState(
          toTrimmedString(liveEntity.state) ?? toTrimmedString(liveEntity.stateLabel),
        );
        return liveState === pending.targetState;
      })
      .map(([entityId]) => entityId);
    removePendingEntities(setAlarmPendingByEntity, resolvedAlarms);
    resolvedAlarms.forEach((entityId) => clearTimeoutForEntity(alarmPendingTimeoutRef, entityId));
  };
  // The latest entries, for the store subscription below.
  const reconcileRef = useRef(reconcile);
  reconcileRef.current = reconcile;
  const hasPending = Object.keys(lockPendingByEntity).length > 0 || Object.keys(alarmPendingByEntity).length > 0;

  useEffect(() => {
    if (isHaConnected && hasPending) reconcileRef.current();
  }, [alarmPendingByEntity, hasPending, isHaConnected, lockPendingByEntity]);

  useEffect(() => {
    if (!isHaConnected || !hasPending) return undefined;
    return store.subscribeRaw(() => reconcileRef.current());
  }, [hasPending, isHaConnected, store]);

  useEffect(() => {
    if (isHaConnected) {
      return;
    }
    clearTimeoutRegistry(lockPendingTimeoutRef);
    clearTimeoutRegistry(alarmPendingTimeoutRef);
    setLockPendingByEntity({});
    setAlarmPendingByEntity({});
  }, [isHaConnected]);

  useEffect(() => () => {
    clearTimeoutRegistry(lockPendingTimeoutRef);
    clearTimeoutRegistry(alarmPendingTimeoutRef);
  }, []);

  return {
    lockPendingByEntity,
    alarmPendingByEntity,
    setLockPending,
    setAlarmPending,
    clearLockPending,
    clearAlarmPending,
  };
}
