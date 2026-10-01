import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceCommandStatus } from './useDeviceCommandCoordinator';
import {
  COMMAND_CONFIRMED_DECAY_MS,
  toCommandFeedbackEntry,
  type CommandFeedbackEntry,
  type CommandFeedbackMap,
} from '../components/dashboard/mainboard/commandFeedbackModel';

/**
 * The single command state machine the cards read from.
 *
 * `useDeviceCommandCoordinator` already owns the transport: it sends, it waits
 * for a state that satisfies the command's own predicate, and it times out.
 * What it does not own is what the user is entitled to see afterwards, and that
 * is the whole of this hook:
 *
 *   idle -> pending -> confirmed -> (decays quietly back to idle)
 *                   -> failed    -> (stays until something replaces it)
 *
 * Nothing here predicts a state. It only reports what the coordinator measured,
 * or reports that nothing was measured, which is the honest alternative to the
 * optimistic writes this replaces.
 */
export function useCommandFeedback({
  statuses,
  confirmedDecayMs = COMMAND_CONFIRMED_DECAY_MS,
}: {
  statuses: Record<string, DeviceCommandStatus>;
  confirmedDecayMs?: number;
}) {
  const [feedbackByEntity, setFeedbackByEntity] = useState<CommandFeedbackMap>({});
  const decayTimersRef = useRef<Record<string, number>>({});
  // Coordinator statuses are retained after they settle, so without a record of
  // what has already been handled every unrelated re-render would restart the
  // decay of an old confirmation.
  const handledSignaturesRef = useRef<Record<string, string>>({});

  const clearDecayTimer = useCallback((entityId: string) => {
    const timeoutId = decayTimersRef.current[entityId];
    if (timeoutId === undefined) return;
    window.clearTimeout(timeoutId);
    delete decayTimersRef.current[entityId];
  }, []);

  const dropEntry = useCallback((entityId: string, key?: string) => {
    clearDecayTimer(entityId);
    setFeedbackByEntity((current) => {
      const existing = current[entityId];
      if (!existing) return current;
      // A newer command on the same entity owns the slot; do not let an older
      // key's settlement erase it.
      if (key !== undefined && existing.key !== key) return current;
      const next = { ...current };
      delete next[entityId];
      return next;
    });
  }, [clearDecayTimer]);

  /** Clears a failure the user has read. Never clears a pending command. */
  const acknowledge = useCallback((entityId: string) => {
    setFeedbackByEntity((current) => {
      const existing = current[entityId];
      if (!existing || existing.state === 'pending') return current;
      const next = { ...current };
      delete next[entityId];
      return next;
    });
    clearDecayTimer(entityId);
  }, [clearDecayTimer]);

  const acknowledgeAll = useCallback(() => {
    Object.keys(decayTimersRef.current).forEach((entityId) => clearDecayTimer(entityId));
    setFeedbackByEntity((current) => {
      const pendingOnly: CommandFeedbackMap = {};
      let changed = false;
      Object.entries(current).forEach(([entityId, entry]) => {
        if (entry.state === 'pending') pendingOnly[entityId] = entry;
        else changed = true;
      });
      return changed ? pendingOnly : current;
    });
  }, [clearDecayTimer]);

  useEffect(() => {
    Object.values(statuses).forEach((status) => {
      const signature = `${status.phase}|${status.updatedAt}|${status.rollbackReason ?? ''}`;
      if (handledSignaturesRef.current[status.key] === signature) return;
      handledSignaturesRef.current[status.key] = signature;

      const entry = toCommandFeedbackEntry(status);
      clearDecayTimer(status.entityId);

      if (!entry) {
        // Superseded or cancelled: the user's own doing, so it leaves no mark.
        dropEntry(status.entityId, status.key);
        return;
      }

      setFeedbackByEntity((current) => ({ ...current, [status.entityId]: entry }));

      if (entry.state === 'confirmed') {
        decayTimersRef.current[status.entityId] = window.setTimeout(() => {
          delete decayTimersRef.current[status.entityId];
          setFeedbackByEntity((current) => {
            const existing = current[status.entityId];
            if (!existing || existing.key !== status.key || existing.state !== 'confirmed') {
              return current;
            }
            const next = { ...current };
            delete next[status.entityId];
            return next;
          });
        }, confirmedDecayMs);
      }
      // A failure is deliberately given no timer. It stays on the card until a
      // new command for the same entity replaces it or the user acknowledges it.
    });
  }, [clearDecayTimer, confirmedDecayMs, dropEntry, statuses]);

  useEffect(() => () => {
    Object.values(decayTimersRef.current).forEach((timeoutId) => window.clearTimeout(timeoutId));
    decayTimersRef.current = {};
  }, []);

  const hasFailures = useMemo(
    () => Object.values(feedbackByEntity).some((entry) => entry.state === 'failed'),
    [feedbackByEntity],
  );

  const getFeedback = useCallback(
    (entityId: string | undefined): CommandFeedbackEntry | undefined =>
      (entityId ? feedbackByEntity[entityId] : undefined),
    [feedbackByEntity],
  );

  return {
    feedbackByEntity,
    getFeedback,
    acknowledge,
    acknowledgeAll,
    hasFailures,
  };
}
