// Home Assistant's states on their way to the store: filtered by the rules
// of the panel bridge, compared with what was there, and published at most
// a few times a second.
import { useCallback, type RefObject } from 'react';
import type { HassEntities } from 'home-assistant-js-websocket';
import { mapHassEntities } from '../../services/haEntityMapping';
import type { HaEntityStore } from '../../services/haEntityStore';
import { HA_ENTITY_ID_PATTERN, MAX_BRIDGE_STATES } from '../../services/panelBridgePayloads';
import { isRecord } from '../../utils/values';

// Coalesce noisy sensor streams. A dashboard does not benefit from repainting
// the whole canvas eight times per second, especially on large HA registries.
const HA_ENTITY_UPDATE_INTERVAL_MS = 250;

// The two rules the panel bridge applies to states before they reach the
// store: an entity id shaped domain.object_id with an object for a state, and
// no more of them than the bridge would accept. `null` is a snapshot refused
// whole. An object that needs no filtering is handed back as it is.
function acceptedEntities(entities: HassEntities): HassEntities | null {
  const entityIds = Object.keys(entities);
  if (entityIds.length > MAX_BRIDGE_STATES) {
    return null;
  }
  const isAccepted = (entityId: string) => HA_ENTITY_ID_PATTERN.test(entityId) && isRecord(entities[entityId]);
  if (entityIds.every(isAccepted)) {
    return entities;
  }
  return Object.fromEntries(entityIds.filter(isAccepted).map((entityId) => [entityId, entities[entityId]])) as HassEntities;
}

export function useEntitySnapshots({
  store,
  rawEntitiesRef,
  pendingEntitiesRef,
  entityUpdateTimeoutRef,
  snapshotRefusedRef,
}: {
  store: HaEntityStore;
  rawEntitiesRef: RefObject<HassEntities>;
  pendingEntitiesRef: RefObject<HassEntities | null>;
  entityUpdateTimeoutRef: RefObject<number | null>;
  snapshotRefusedRef: RefObject<boolean>;
}) {
  const clearPendingEntityUpdate = useCallback(() => {
    if (entityUpdateTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(entityUpdateTimeoutRef.current);
    }
    entityUpdateTimeoutRef.current = null;
    pendingEntitiesRef.current = null;
  }, [
    // From the connection hook: they never change, and are listed for the lint rule only.
    entityUpdateTimeoutRef, pendingEntitiesRef,
  ]);

  const publishEntitySnapshot = useCallback((received: HassEntities, hassUrl: string) => {
    const accepted = acceptedEntities(received);
    if (!accepted && !snapshotRefusedRef.current) {
      snapshotRefusedRef.current = true;
      console.warn('[CasaUI:connection] snapshot refused: more entities than Casa UI accepts', {
        source: 'websocket',
        received: Object.keys(received).length,
        limit: MAX_BRIDGE_STATES,
      });
    }
    // A refused snapshot leaves an empty Home, as it does in the panel.
    const entities = accepted ?? {};
    const previousRawEntities = rawEntitiesRef.current;
    const changedEntities: HassEntities = {};
    let changed = false;

    Object.entries(entities).forEach(([entityId, entity]) => {
      if (previousRawEntities[entityId] === entity) {
        return;
      }
      changedEntities[entityId] = entity;
      changed = true;
    });
    const removedEntityIds = Object.keys(previousRawEntities).filter((entityId) => !(entityId in entities));
    if (removedEntityIds.length > 0) {
      changed = true;
    }

    rawEntitiesRef.current = entities;
    if (!changed) {
      return;
    }

    store.patch(mapHassEntities(changedEntities, hassUrl, store.getRawSnapshot()), removedEntityIds);
  }, [
    store,
    // From the connection hook: they never change, and are listed for the lint rule only.
    snapshotRefusedRef, rawEntitiesRef,
  ]);

  const queueEntitySnapshot = useCallback(
    (entities: HassEntities, hassUrl: string) => {
      pendingEntitiesRef.current = entities;
      if (entityUpdateTimeoutRef.current !== null) {
        return;
      }

      // Publish the initial HA snapshot immediately. Subsequent state_changed
      // bursts are coalesced so large installations cannot force a complete
      // dashboard render for every sensor event.
      if (Object.keys(rawEntitiesRef.current).length === 0) {
        const initialSnapshot = pendingEntitiesRef.current;
        pendingEntitiesRef.current = null;
        if (initialSnapshot) {
          publishEntitySnapshot(initialSnapshot, hassUrl);
        }
        return;
      }

      entityUpdateTimeoutRef.current = window.setTimeout(() => {
        entityUpdateTimeoutRef.current = null;
        const latestSnapshot = pendingEntitiesRef.current;
        pendingEntitiesRef.current = null;
        if (latestSnapshot) {
          publishEntitySnapshot(latestSnapshot, hassUrl);
        }
      }, HA_ENTITY_UPDATE_INTERVAL_MS);
    },
    [
      publishEntitySnapshot,
      // From the connection hook: they never change, and are listed for the lint rule only.
      pendingEntitiesRef, entityUpdateTimeoutRef, rawEntitiesRef,
    ],
  );

  return { clearPendingEntityUpdate, queueEntitySnapshot };
}
