import { useEffect, useSyncExternalStore } from 'react';
import { useHaRegistryService } from '../context/HaDataContext';
import type { HaRegistryKind, HaRegistryService, HaRegistrySnapshot } from '../services/haRegistryService';

/**
 * The registries a screen needs, from the shared registry service. Asking
 * loads them once; after that they change only when Home Assistant reports a
 * change, and every screen sees the same copy.
 */
export function useHaRegistries(kinds: readonly HaRegistryKind[], service?: HaRegistryService): HaRegistrySnapshot {
  const contextService = useHaRegistryService();
  const source = service ?? contextService;
  const key = kinds.join('|');
  useEffect(() => {
    if (!key) return undefined;
    return source.require(key.split('|') as HaRegistryKind[]);
  }, [key, source]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}
