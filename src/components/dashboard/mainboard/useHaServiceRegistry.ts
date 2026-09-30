import { useEffect, useState } from 'react';
import type { HaServiceRegistry } from './mainBoardCameraModel';
import type { HaApiCaller } from './useAdminGuards';

/**
 * The services Home Assistant offers, loaded once per connection: a camera's
 * pan and tilt service and a domain's own on/off service are looked up here.
 */
export function useHaServiceRegistry({ isHaConnected, callHaApi }: { isHaConnected: boolean; callHaApi: HaApiCaller }) {
  const [haServiceRegistry, setHaServiceRegistry] = useState<HaServiceRegistry | null>(null);

  useEffect(() => {
    if (!isHaConnected) {
      setHaServiceRegistry(null);
      return;
    }
    let cancelled = false;
    const loadServices = async () => {
      const payload = await callHaApi<unknown>({ type: 'get_services' }, { reportError: false });
      if (cancelled || !payload || typeof payload !== 'object') {
        return;
      }
      setHaServiceRegistry(payload as HaServiceRegistry);
    };
    void loadServices();
    return () => {
      cancelled = true;
    };
  }, [callHaApi, isHaConnected]);

  return haServiceRegistry;
}
