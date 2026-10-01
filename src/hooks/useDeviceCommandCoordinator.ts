import { useCallback, useEffect, useRef, useState } from 'react';
import type { HaEntityStore } from '../services/haEntityStore';
import { noteClientLogCommandFailure } from '../services/clientLog';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';

export type DeviceCommandPhase =
  | 'idle'
  | 'sending'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'error'
  | 'rollback';

export type DeviceCommandRollbackReason =
  | 'service_rejected'
  | 'service_error'
  | 'confirmation_timeout'
  | 'connection_lost'
  | 'superseded'
  | 'cancelled';

export type DeviceCommandStatus = {
  key: string;
  entityId: string;
  domain: string;
  service: string;
  phase: DeviceCommandPhase;
  startedAt: number;
  updatedAt: number;
  rollbackReason?: DeviceCommandRollbackReason;
  errorMessage?: string;
  // Past the usual wait and still watched: the device may simply be slow
  // (a cloud integration), so the interface says "still waiting", not "failed".
  slow?: boolean;
  // Confirmed after the command had already been reported as unconfirmed: the
  // device got there in the end, and the earlier failure no longer holds.
  late?: boolean;
};

// How much longer a slow command is watched before it counts as failed.
export const DEFAULT_SLOW_COMMAND_GRACE_MS = 30_000;
// How long an unconfirmed command is still watched afterwards, so that a device
// that reports its new state very late clears the failure it was given.
export const DEFAULT_LATE_CONFIRMATION_WINDOW_MS = 120_000;

export type DeviceCommandRequest = {
  key?: string;
  entityId: string;
  domain: string;
  service: string;
  timeoutMs?: number;
  confirmation?: 'entity_state' | 'service_response';
  send: () => Promise<boolean>;
  confirm?: (entity: HaEntityState | undefined) => boolean;
  onOptimistic?: () => void;
  onAwaitingConfirmation?: () => void;
  onConfirmed?: (entity: HaEntityState | undefined) => void;
  onRollback?: (reason: DeviceCommandRollbackReason, entity: HaEntityState | undefined) => void;
};

type RuntimeCommand = {
  id: number;
  status: DeviceCommandStatus;
  confirm?: DeviceCommandRequest['confirm'];
  onConfirmed?: DeviceCommandRequest['onConfirmed'];
  onRollback?: DeviceCommandRequest['onRollback'];
  timeoutId?: ReturnType<typeof globalThis.setTimeout>;
  graceTimeoutId?: ReturnType<typeof globalThis.setTimeout>;
};

// A command that timed out, still compared against the entity for a while.
type LateWatch = {
  status: DeviceCommandStatus;
  confirm: NonNullable<DeviceCommandRequest['confirm']>;
  until: number;
};

function commandKey(request: DeviceCommandRequest) {
  return request.key?.trim() || `${request.domain}.${request.service}:${request.entityId}`;
}

/**
 * Home Assistant's own words about why it refused the call, or nothing.
 *
 * This deliberately invents no copy. A caller that gets undefined knows only
 * that the call failed, and the interface says that in the user's language
 * instead of repeating a sentence that was never spoken.
 */
function errorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return undefined;
}

export function useDeviceCommandCoordinator({
  entities,
  store,
  isReliable,
  defaultTimeoutMs = 8000,
  slowGraceMs = DEFAULT_SLOW_COMMAND_GRACE_MS,
  lateConfirmationWindowMs = DEFAULT_LATE_CONFIRMATION_WINDOW_MS,
  minimumTimeoutForEntity,
}: {
  // The states commands confirm against: a map, or the store's raw layer,
  // which is watched without rendering the caller on every change.
  entities?: HaEntityStateMap;
  store?: Pick<HaEntityStore, 'getRawSnapshot' | 'subscribeRaw'>;
  isReliable: boolean;
  defaultTimeoutMs?: number;
  slowGraceMs?: number;
  lateConfirmationWindowMs?: number;
  // A longer first wait for some devices, e.g. those behind a cloud service.
  minimumTimeoutForEntity?: (entityId: string) => number | undefined;
}) {
  const minimumTimeoutRef = useRef(minimumTimeoutForEntity);
  minimumTimeoutRef.current = minimumTimeoutForEntity;
  const [statuses, setStatuses] = useState<Record<string, DeviceCommandStatus>>({});
  const runtimeRef = useRef<Map<string, RuntimeCommand>>(new Map());
  const lateWatchRef = useRef<Map<string, LateWatch>>(new Map());
  const entitiesRef = useRef<HaEntityStateMap>(entities ?? {});
  const storeRef = useRef(store);
  const reliableRef = useRef(isReliable);
  const sequenceRef = useRef(0);
  const mountedRef = useRef(true);
  entitiesRef.current = entities ?? {};
  storeRef.current = store;
  reliableRef.current = isReliable;
  const readEntities = useCallback(
    (): HaEntityStateMap => storeRef.current?.getRawSnapshot() ?? entitiesRef.current,
    [],
  );

  const publish = useCallback((status: DeviceCommandStatus) => {
    if (!mountedRef.current) return;
    setStatuses((current) => ({ ...current, [status.key]: status }));
  }, []);

  const clearRuntimeTimer = useCallback((runtime: RuntimeCommand) => {
    if (runtime.timeoutId !== undefined) {
      globalThis.clearTimeout(runtime.timeoutId);
      runtime.timeoutId = undefined;
    }
    if (runtime.graceTimeoutId !== undefined) {
      globalThis.clearTimeout(runtime.graceTimeoutId);
      runtime.graceTimeoutId = undefined;
    }
  }, []);

  const settleConfirmed = useCallback((key: string, expectedId?: number) => {
    const runtime = runtimeRef.current.get(key);
    if (!runtime || (expectedId !== undefined && runtime.id !== expectedId)) return false;
    clearRuntimeTimer(runtime);
    const entity = readEntities()[runtime.status.entityId];
    runtime.status = {
      ...runtime.status,
      phase: 'confirmed',
      updatedAt: Date.now(),
      rollbackReason: undefined,
      errorMessage: undefined,
      slow: undefined,
    };
    runtimeRef.current.delete(key);
    publish(runtime.status);
    runtime.onConfirmed?.(entity);
    return true;
  }, [clearRuntimeTimer, publish, readEntities]);

  const settleRollback = useCallback((
    key: string,
    reason: DeviceCommandRollbackReason,
    phase: 'error' | 'rollback' = 'rollback',
    message?: string,
    expectedId?: number,
  ) => {
    const runtime = runtimeRef.current.get(key);
    if (!runtime || (expectedId !== undefined && runtime.id !== expectedId)) return false;
    clearRuntimeTimer(runtime);
    const entity = readEntities()[runtime.status.entityId];
    runtime.status = {
      ...runtime.status,
      phase,
      updatedAt: Date.now(),
      rollbackReason: reason,
      errorMessage: message,
    };
    runtimeRef.current.delete(key);
    if (reason === 'confirmation_timeout' && runtime.confirm && lateConfirmationWindowMs > 0) {
      lateWatchRef.current.set(key, {
        status: runtime.status,
        confirm: runtime.confirm,
        until: Date.now() + lateConfirmationWindowMs,
      });
    }
    publish(runtime.status);
    // Counted, not sent: only the same failure repeating becomes a report.
    noteClientLogCommandFailure({
      domain: runtime.status.domain,
      service: runtime.status.service,
      reason,
    });
    runtime.onRollback?.(reason, entity);
    return true;
  }, [clearRuntimeTimer, lateConfirmationWindowMs, publish, readEntities]);

  // Only the status changes: the command's own callbacks already ran their
  // rollback, and replaying onConfirmed this late could undo newer work.
  const settleLateConfirmations = useCallback((currentEntities: HaEntityStateMap) => {
    const now = Date.now();
    lateWatchRef.current.forEach((watch, key) => {
      if (now > watch.until) {
        lateWatchRef.current.delete(key);
        return;
      }
      if (!watch.confirm(currentEntities[watch.status.entityId])) return;
      lateWatchRef.current.delete(key);
      publish({
        ...watch.status,
        phase: 'confirmed',
        updatedAt: now,
        rollbackReason: undefined,
        errorMessage: undefined,
        slow: undefined,
        late: true,
      });
    });
  }, [publish]);

  // A new command on an entity makes any older one on it moot: its state can
  // no longer be told apart from what the new command does.
  const dropLateWatchesFor = useCallback((entityId: string) => {
    lateWatchRef.current.forEach((watch, key) => {
      if (watch.status.entityId === entityId) lateWatchRef.current.delete(key);
    });
  }, []);

  const run = useCallback(async (request: DeviceCommandRequest) => {
    const key = commandKey(request);
    const now = Date.now();
    dropLateWatchesFor(request.entityId);
    if (!reliableRef.current) {
      const status: DeviceCommandStatus = {
        key,
        entityId: request.entityId,
        domain: request.domain,
        service: request.service,
        phase: 'error',
        startedAt: now,
        updatedAt: now,
        rollbackReason: 'connection_lost',
      };
      publish(status);
      request.onRollback?.('connection_lost', readEntities()[request.entityId]);
      return false;
    }

    settleRollback(key, 'superseded');
    const id = sequenceRef.current + 1;
    sequenceRef.current = id;
    const status: DeviceCommandStatus = {
      key,
      entityId: request.entityId,
      domain: request.domain,
      service: request.service,
      phase: 'sending',
      startedAt: now,
      updatedAt: now,
    };
    const runtime: RuntimeCommand = {
      id,
      status,
      confirm: request.confirm,
      onConfirmed: request.onConfirmed,
      onRollback: request.onRollback,
    };
    runtimeRef.current.set(key, runtime);
    request.onOptimistic?.();
    publish(status);

    let accepted = false;
    try {
      accepted = await request.send();
    } catch (error) {
      settleRollback(key, 'service_error', 'error', errorMessage(error), id);
      return false;
    }

    const active = runtimeRef.current.get(key);
    if (!active || active.id !== id) return false;
    if (!accepted) {
      settleRollback(key, 'service_rejected', 'error', undefined, id);
      return false;
    }
    if (!reliableRef.current) {
      settleRollback(key, 'connection_lost', 'rollback', undefined, id);
      return false;
    }

    if (request.confirmation === 'service_response') {
      settleConfirmed(key, id);
      return true;
    }

    const entity = readEntities()[request.entityId];
    if (request.confirm?.(entity)) {
      settleConfirmed(key, id);
      return true;
    }

    active.status = {
      ...active.status,
      phase: 'awaiting_confirmation',
      updatedAt: Date.now(),
    };
    publish(active.status);
    request.onAwaitingConfirmation?.();
    const timeoutMs = Math.max(
      500,
      request.timeoutMs ?? defaultTimeoutMs,
      minimumTimeoutRef.current?.(request.entityId) ?? 0,
    );
    active.timeoutId = globalThis.setTimeout(() => {
      const current = runtimeRef.current.get(key);
      if (!current || current.id !== id) return;
      current.timeoutId = undefined;
      if (slowGraceMs <= 0) {
        settleRollback(key, 'confirmation_timeout', 'rollback', undefined, id);
        return;
      }
      current.status = { ...current.status, slow: true, updatedAt: Date.now() };
      publish(current.status);
      current.graceTimeoutId = globalThis.setTimeout(() => {
        settleRollback(key, 'confirmation_timeout', 'rollback', undefined, id);
      }, slowGraceMs);
    }, timeoutMs);
    return true;
  }, [defaultTimeoutMs, dropLateWatchesFor, publish, readEntities, settleConfirmed, settleRollback, slowGraceMs]);

  const cancelAll = useCallback((reason: DeviceCommandRollbackReason = 'cancelled') => {
    [...runtimeRef.current.keys()].forEach((key) => settleRollback(key, reason));
  }, [settleRollback]);

  const cancel = useCallback((key: string, reason: DeviceCommandRollbackReason = 'cancelled') => (
    settleRollback(key, reason)
  ), [settleRollback]);

  const clearStatus = useCallback((key: string) => {
    if (!mountedRef.current) return;
    setStatuses((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  // Every command waiting for a state is checked against the new states.
  const reconcile = useCallback((currentEntities: HaEntityStateMap) => {
    runtimeRef.current.forEach((runtime, key) => {
      if (runtime.status.phase !== 'awaiting_confirmation') return;
      const entity = currentEntities[runtime.status.entityId];
      if (runtime.confirm?.(entity)) settleConfirmed(key, runtime.id);
    });
    settleLateConfirmations(currentEntities);
  }, [settleConfirmed, settleLateConfirmations]);

  useEffect(() => {
    if (!isReliable) {
      cancelAll('connection_lost');
      return;
    }
    reconcile(readEntities());
  }, [cancelAll, entities, isReliable, readEntities, reconcile]);

  useEffect(() => {
    if (!store) return undefined;
    return store.subscribeRaw(() => {
      if (reliableRef.current) reconcile(store.getRawSnapshot());
    });
  }, [reconcile, store]);

  useEffect(() => {
    // Re-arm on mount. React StrictMode mounts, unmounts and mounts again in
    // development, and without this the cleanup left the flag false for the
    // life of the hook, so no command ever reported its sending or pending
    // state again.
    mountedRef.current = true;
    // Both refs hold the same Map for the life of the hook (never reassigned).
    const runtimes = runtimeRef.current;
    const lateWatches = lateWatchRef.current;
    return () => {
      mountedRef.current = false;
      runtimes.forEach(clearRuntimeTimer);
      runtimes.clear();
      lateWatches.clear();
    };
  }, [clearRuntimeTimer]);

  return {
    statuses,
    run,
    cancel,
    cancelAll,
    clearStatus,
  };
}
