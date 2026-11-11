// Puts what the parent page reports about Home Assistant's entities into the
// entity store: a full snapshot, one changed state, or a batch of changes.
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { HassEntities } from 'home-assistant-js-websocket';
import { mapHassEntities } from '../../services/haEntityMapping';
import { normalizeHassUrl } from '../../services/haLive';
import type { HaEntityStore } from '../../services/haEntityStore';
import { type HaArea, parseAreaRegistryPayload } from '../../services/haAreas';
import {
  type HaPanelSnapshotPayload,
  type HaPanelStateChangedPayload,
  type HaPanelStatesChangedPayload,
  HA_ENTITY_ID_PATTERN,
  MAX_BRIDGE_STATES,
  toObjectMap,
} from '../../services/panelBridgePayloads';
import { isRecord } from '../../utils/values';

export function useBridgeEntityUpdates({
  store,
  hassUrlRef,
  setHaAreas,
}: {
  store: HaEntityStore;
  hassUrlRef: RefObject<string>;
  setHaAreas: Dispatch<SetStateAction<HaArea[]>>;
}) {
  const applySnapshot = useCallback((payload: HaPanelSnapshotPayload) => {
    const urlCandidate = typeof payload.hassUrl === 'string' ? normalizeHassUrl(payload.hassUrl) : '';
    if (urlCandidate) {
      hassUrlRef.current = urlCandidate;
    }

    const stateMap = toObjectMap(payload.states);
    if (stateMap) {
      // Every entity is mapped again, and the store keeps the object of each
      // one that did not change, so a resync wakes nothing up for them.
      store.replace(
        mapHassEntities(stateMap as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot()),
      );
    }

    if (payload.areas !== undefined) {
      setHaAreas(parseAreaRegistryPayload(payload.areas));
    }
  }, [
    store,
    // From the connection hook: they never change, and are listed for the lint rule only.
    hassUrlRef, setHaAreas,
  ]);

  const applyStateChanged = useCallback((payload: HaPanelStateChangedPayload) => {
    const entityId = typeof payload.entityId === 'string' ? payload.entityId.trim() : '';
    if (!HA_ENTITY_ID_PATTERN.test(entityId)) {
      return;
    }

    if (payload.state === null || payload.state === undefined) {
      store.patch({}, [entityId]);
      return;
    }

    if (!isRecord(payload.state)) {
      return;
    }

    store.patch(
      mapHassEntities(
        { [entityId]: payload.state } as unknown as HassEntities,
        hassUrlRef.current,
        store.getRawSnapshot(),
      ),
    );
  }, [
    store,
    // From the connection hook: it never changes, and is listed for the lint rule only.
    hassUrlRef,
  ]);

  // A batch of changes becomes one store update, so its subscribers render
  // once per burst of Home Assistant events instead of once per entity.
  const applyStatesChanged = useCallback((payload: HaPanelStatesChangedPayload) => {
    if (!Array.isArray(payload.changes)) {
      return;
    }
    const updated: Record<string, unknown> = {};
    const removed: string[] = [];
    for (const change of payload.changes.slice(0, MAX_BRIDGE_STATES)) {
      if (!isRecord(change)) continue;
      const entityId = typeof change.entityId === 'string' ? change.entityId.trim() : '';
      if (!HA_ENTITY_ID_PATTERN.test(entityId)) continue;
      if (change.state === null || change.state === undefined) {
        removed.push(entityId);
      } else if (isRecord(change.state)) {
        updated[entityId] = change.state;
      }
    }
    if (removed.length === 0 && Object.keys(updated).length === 0) {
      return;
    }
    const mapped = Object.keys(updated).length > 0
      ? mapHassEntities(updated as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot())
      : {};
    store.patch(mapped, removed);
  }, [
    store,
    // From the connection hook: it never changes, and is listed for the lint rule only.
    hassUrlRef,
  ]);

  return { applySnapshot, applyStateChanged, applyStatesChanged };
}
