import React from 'react';
import {
  createHaAppConfigurationsRepository,
  type SharedAppConfigurationsDocument,
} from '../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import {
  EMPTY_LIGHT_LOCKOUT_CONFIG,
  LIGHT_LOCKOUTS_APP_ID,
  parseLightLockoutConfig,
  pruneLightLockoutConfig,
  type LightLockoutConfig,
  type LockoutBinding,
} from '../services/lightLockouts';

/**
 * Stores which entity means "this light is being held off".
 *
 * The binding describes the house — the same automation holds the same light
 * for whoever is looking — so it lives in Casa UI's own shared app
 * configuration document in Home Assistant, exactly where the property grouping
 * lives, and never in the entity, device or area registries. Those belong to
 * the user and to Home Assistant; this is a Casa UI opinion about them.
 *
 * There is no per-device half to this one: unlike the property *selection*,
 * which is a view preference, a lockout is a fact about the installation.
 */

export type LightLockoutsSaveState = 'idle' | 'saving' | 'error' | 'readonly';

type UseLightLockoutsOptions = {
  haConnected: boolean;
  canManage: boolean;
  callApi?: DashboardHaApiCaller;
  currentUserId?: string;
  /** Area ids that still exist, so stale bindings can be dropped on save. */
  knownAreaIds: readonly string[];
  /** Entity ids that still exist, for the same reason. */
  knownEntityIds: readonly string[];
};

export function useLightLockouts({
  haConnected,
  canManage,
  callApi,
  currentUserId = '',
  knownAreaIds,
  knownEntityIds,
}: UseLightLockoutsOptions) {
  const [config, setConfig] = React.useState<LightLockoutConfig>(EMPTY_LIGHT_LOCKOUT_CONFIG);
  const [revision, setRevision] = React.useState<number | null>(null);
  const [saveState, setSaveState] = React.useState<LightLockoutsSaveState>('idle');

  const haConnectedRef = React.useRef(haConnected);
  haConnectedRef.current = haConnected;
  const canManageRef = React.useRef(canManage);
  canManageRef.current = canManage;
  const callApiRef = React.useRef(callApi);
  callApiRef.current = callApi;

  // Held in a ref for the same reason the property repository is: a new
  // identity on every render would re-run the load effect forever.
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
      setConfig(EMPTY_LIGHT_LOCKOUT_CONFIG);
      setRevision(null);
      return;
    }
    setConfig(parseLightLockoutConfig(document.apps[LIGHT_LOCKOUTS_APP_ID]));
    setRevision(document.revision);
  }, []);

  // A failure to load is not surfaced: no stored binding simply means no light
  // is known to be held, which is the honest default and the state every
  // installation starts in.
  React.useEffect(() => {
    if (!haConnected || !callApi) return;
    let cancelled = false;
    void (async () => {
      const result = await repository.load();
      if (cancelled) return;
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

  const areaIdSet = React.useMemo(() => new Set(knownAreaIds), [knownAreaIds]);
  const entityIdSet = React.useMemo(() => new Set(knownEntityIds), [knownEntityIds]);

  const persist = React.useCallback(
    async (next: LightLockoutConfig) => {
      const pruned = pruneLightLockoutConfig(next, areaIdSet, entityIdSet);
      setConfig(pruned);
      if (!haConnected || !callApiRef.current) {
        setSaveState('readonly');
        return false;
      }
      setSaveState('saving');
      const result = await repository.saveAppConfiguration(
        LIGHT_LOCKOUTS_APP_ID,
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
        // Take the other writer's document as the base and re-apply this change
        // on top of it, rather than overwriting a binding someone else added.
        const currentConfig = result.current
          ? parseLightLockoutConfig(result.current.apps[LIGHT_LOCKOUTS_APP_ID])
          : EMPTY_LIGHT_LOCKOUT_CONFIG;
        const merged = pruneLightLockoutConfig(
          {
            byRoom: { ...currentConfig.byRoom, ...pruned.byRoom },
            byLight: { ...currentConfig.byLight, ...pruned.byLight },
          },
          areaIdSet,
          entityIdSet,
        );
        const retry = await repository.saveAppConfiguration(
          LIGHT_LOCKOUTS_APP_ID,
          merged,
          result.current ? result.current.revision : null,
          currentUserId,
        );
        if (retry.status === 'saved') {
          setConfig(merged);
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
    [areaIdSet, currentUserId, entityIdSet, haConnected, repository, revision],
  );

  /** Binds, or with a null binding clears, the lockout for one light. */
  const setLightBinding = React.useCallback(
    (lightEntityId: string, binding: LockoutBinding | null) => {
      const byLight = { ...config.byLight };
      if (binding && binding.holdEntityId) byLight[lightEntityId] = binding;
      else delete byLight[lightEntityId];
      return persist({ byRoom: config.byRoom, byLight });
    },
    [config, persist],
  );

  /** Binds, or clears, the lockout that applies to every light in one room. */
  const setRoomBinding = React.useCallback(
    (areaId: string, binding: LockoutBinding | null) => {
      const byRoom = { ...config.byRoom };
      if (binding && binding.holdEntityId) byRoom[areaId] = binding;
      else delete byRoom[areaId];
      return persist({ byRoom, byLight: config.byLight });
    },
    [config, persist],
  );

  return {
    config,
    saveState,
    setLightBinding,
    setRoomBinding,
  };
}

export type LightLockoutsController = ReturnType<typeof useLightLockouts>;
