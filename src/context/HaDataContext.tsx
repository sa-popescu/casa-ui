import { createContext, useContext, type ReactNode } from 'react';
import { createHaEntityStore, type HaEntityStore } from '../services/haEntityStore';
import { createHaRegistryService, type HaRegistryService } from '../services/haRegistryService';

// Outside a provider (a component rendered on its own in a test, a page
// before the board mounts) the hooks read an empty store and registries that
// never load, instead of failing.
const EMPTY_STORE = createHaEntityStore();
const EMPTY_REGISTRIES = createHaRegistryService();

const HaEntityStoreContext = createContext<HaEntityStore>(EMPTY_STORE);
const HaRegistryServiceContext = createContext<HaRegistryService>(EMPTY_REGISTRIES);

/**
 * Hands the active transport's entity store and the registry service to the
 * screens below. Both are external stores: this provider's value changes only
 * when the transport itself does, never on a state change.
 */
export function HaDataProvider({
  store,
  registries,
  children,
}: {
  store: HaEntityStore;
  registries: HaRegistryService;
  children: ReactNode;
}) {
  return (
    <HaEntityStoreContext.Provider value={store}>
      <HaRegistryServiceContext.Provider value={registries}>{children}</HaRegistryServiceContext.Provider>
    </HaEntityStoreContext.Provider>
  );
}

export function useHaEntityStore(): HaEntityStore {
  return useContext(HaEntityStoreContext);
}

export function useHaRegistryService(): HaRegistryService {
  return useContext(HaRegistryServiceContext);
}
