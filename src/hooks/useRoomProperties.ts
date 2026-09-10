import React from 'react';
import {
  createHaAppConfigurationsRepository,
  type SharedAppConfigurationsDocument,
} from '../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from '../services/safeStorage';
import {
  deriveRoomProperties,
  EMPTY_ROOM_PROPERTY_OVERRIDES,
  nextCustomPropertyId,
  parseRoomPropertyOverrides,
  pruneRoomPropertyOverrides,
  resolveSelectedProperty,
  ROOM_PROPERTIES_APP_ID,
  SELECTED_PROPERTY_STORAGE_KEY,
  type PropertyAreaInput,
  type PropertyFloorInput,
  type RoomProperty,
  type RoomPropertyOverrides,
} from '../services/roomProperties';

/**
 * Wires the property derivation to its two very different stores.
 *
 * The *grouping* — which floors make up which property, and what each property
 * is called — describes the house, so it belongs to the house: it lives in the
 * app's own shared configuration document in Home Assistant, next to the other
 * app settings, and never in the floor or area registries.
 *
 * The *selection* — which of those properties this browser is currently looking
 * at — is a view preference like the language and the theme, so it stays on the
 * device, in guarded Web Storage. Two people looking at two different homes from
 * two phones is the normal case, not a conflict to resolve.
 */

export type RoomPropertiesSaveState = 'idle' | 'saving' | 'error' | 'readonly';

type UseRoomPropertiesOptions = {
  floors: readonly PropertyFloorInput[];
  areas: readonly PropertyAreaInput[];
  haConnected: boolean;
  canManage: boolean;
  callApi?: DashboardHaApiCaller;
  currentUserId?: string;
};

function readStoredSelectedPropertyId(): string | null {
  const raw = safeGetItem(getSafeStorage(), SELECTED_PROPERTY_STORAGE_KEY);
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function useRoomProperties({
  floors,
  areas,
  haConnected,
  canManage,
  callApi,
  currentUserId = '',
}: UseRoomPropertiesOptions) {
  const [overrides, setOverrides] = React.useState<RoomPropertyOverrides>(
    EMPTY_ROOM_PROPERTY_OVERRIDES,
  );
  const [revision, setRevision] = React.useState<number | null>(null);
  const [saveState, setSaveState] = React.useState<RoomPropertiesSaveState>('idle');
  const [selectedPropertyId, setSelectedPropertyId] = React.useState<string | null>(
    readStoredSelectedPropertyId,
  );
  // True once the stored grouping has been asked for, whatever the answer.
  // Until then `properties` is the derived default and may still change.
  const [hasLoaded, setHasLoaded] = React.useState(false);

  const haConnectedRef = React.useRef(haConnected);
  haConnectedRef.current = haConnected;
  const canManageRef = React.useRef(canManage);
  canManageRef.current = canManage;

  const callApiRef = React.useRef(callApi);
  callApiRef.current = callApi;

  // Held in a ref, not in state: the repository must not be able to change
  // identity between renders, or the load effect below would re-run on every
  // render and keep replacing the overrides object.
  const repositoryRef = React.useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => {
        const call = callApiRef.current;
        if (!call) throw new Error('Home Assistant is not available.');
        return call(message, options);
      },
      isConnected: () => haConnectedRef.current && Boolean(callApiRef.current),
      canManage: () => canManageRef.current,
    }),
  );
  const repository = repositoryRef.current;

  const applyDocument = React.useCallback((document: SharedAppConfigurationsDocument | null) => {
    if (!document) {
      setOverrides(EMPTY_ROOM_PROPERTY_OVERRIDES);
      setRevision(null);
      return;
    }
    setOverrides(parseRoomPropertyOverrides(document.apps[ROOM_PROPERTIES_APP_ID]));
    setRevision(document.revision);
  }, []);

  // Load the stored grouping once the connection is up. A failure is not worth
  // surfacing: the derived default is a complete, usable grouping on its own.
  React.useEffect(() => {
    if (!haConnected || !callApi) return;
    let cancelled = false;
    void (async () => {
      const result = await repository.load();
      if (cancelled) return;
      setHasLoaded(true);
      if (result.status === 'found') {
        applyDocument(result.document);
      } else if (result.status === 'empty') {
        applyDocument(null);
      } else if (result.status === 'unsupported' || result.status === 'unauthorized') {
        setSaveState('readonly');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyDocument, callApi, haConnected, repository]);

  const properties = React.useMemo<RoomProperty[]>(
    () => deriveRoomProperties(floors, areas, overrides),
    [areas, floors, overrides],
  );

  const selectedProperty = React.useMemo(
    () => resolveSelectedProperty(properties, selectedPropertyId),
    [properties, selectedPropertyId],
  );

  // Persist the selection per device, and drop the key when there is nothing
  // meaningful to remember, so a home that stops being multi-property does not
  // keep a stale pointer around.
  React.useEffect(() => {
    if (!selectedProperty || properties.length < 2) {
      safeRemoveItem(getSafeStorage(), SELECTED_PROPERTY_STORAGE_KEY);
      return;
    }
    safeSetItem(getSafeStorage(), SELECTED_PROPERTY_STORAGE_KEY, selectedProperty.id);
  }, [properties.length, selectedProperty]);

  const persistOverrides = React.useCallback(
    async (next: RoomPropertyOverrides) => {
      const pruned = pruneRoomPropertyOverrides(next, floors);
      setOverrides(pruned);
      if (!haConnected || !callApiRef.current) {
        setSaveState('readonly');
        return false;
      }
      setSaveState('saving');
      const result = await repository.saveAppConfiguration(
        ROOM_PROPERTIES_APP_ID,
        pruned,
        revision,
        currentUserId,
      );
      if (result.status === 'saved') {
        setRevision(result.document.revision);
        setSaveState('idle');
        return true;
      }
      if (result.status === 'conflict') {
        // Someone else changed the shared document. Take their version as the
        // base and re-apply this change on top of it rather than overwriting.
        const currentOverrides = result.current
          ? parseRoomPropertyOverrides(result.current.apps[ROOM_PROPERTIES_APP_ID])
          : EMPTY_ROOM_PROPERTY_OVERRIDES;
        const merged = pruneRoomPropertyOverrides(
          {
            floorAssignments: { ...currentOverrides.floorAssignments, ...pruned.floorAssignments },
            names: { ...currentOverrides.names, ...pruned.names },
          },
          floors,
        );
        const retry = await repository.saveAppConfiguration(
          ROOM_PROPERTIES_APP_ID,
          merged,
          result.current ? result.current.revision : null,
          currentUserId,
        );
        if (retry.status === 'saved') {
          setOverrides(merged);
          setRevision(retry.document.revision);
          setSaveState('idle');
          return true;
        }
        setSaveState('error');
        return false;
      }
      setSaveState(
        result.status === 'unauthorized' || result.status === 'unsupported' ? 'readonly' : 'error',
      );
      return false;
    },
    [currentUserId, floors, haConnected, repository, revision],
  );

  const assignFloorToProperty = React.useCallback(
    (floorId: string, propertyId: string) =>
      persistOverrides({
        floorAssignments: { ...overrides.floorAssignments, [floorId]: propertyId },
        names: overrides.names,
      }),
    [overrides, persistOverrides],
  );

  const moveFloorToNewProperty = React.useCallback(
    (floorId: string) => {
      const propertyId = nextCustomPropertyId([
        ...properties.map((property) => property.id),
        ...Object.values(overrides.floorAssignments),
      ]);
      return persistOverrides({
        floorAssignments: { ...overrides.floorAssignments, [floorId]: propertyId },
        names: overrides.names,
      });
    },
    [overrides, persistOverrides, properties],
  );

  const renameProperty = React.useCallback(
    (propertyId: string, name: string) => {
      const trimmed = name.trim();
      const names = { ...overrides.names };
      if (trimmed) {
        names[propertyId] = trimmed;
      } else {
        delete names[propertyId];
      }
      return persistOverrides({ floorAssignments: overrides.floorAssignments, names });
    },
    [overrides, persistOverrides],
  );

  const resetGrouping = React.useCallback(
    () => persistOverrides(EMPTY_ROOM_PROPERTY_OVERRIDES),
    [persistOverrides],
  );

  const selectProperty = React.useCallback((propertyId: string) => {
    setSelectedPropertyId(propertyId);
  }, []);

  return {
    properties,
    selectedProperty,
    selectProperty,
    hasLoaded,
    /** The stored corrections, so a name field can tell a guess from a choice. */
    overrides,
    hasMultipleProperties: properties.length > 1,
    isGroupingCustomised:
      Object.keys(overrides.floorAssignments).length > 0 || Object.keys(overrides.names).length > 0,
    saveState,
    assignFloorToProperty,
    moveFloorToNewProperty,
    renameProperty,
    resetGrouping,
  };
}

export type RoomPropertiesController = ReturnType<typeof useRoomProperties>;
