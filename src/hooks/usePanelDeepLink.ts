import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { buildStandaloneLocation, isStandaloneRoute } from '../navigation/standaloneRoutes';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Opens the view named by a Home Assistant URL below the panel, so
// https://<ha>/casaui/bebe lands directly on the baby monitor.
//
// The parent bridge sends `ha-panel-route` on load and on every route change,
// and answers `ha-panel-request-route`. A path is acted on only the first time
// it arrives, so a repeated message cannot pull the user back into a view they
// have just left. An older bridge never answers, and nothing happens.
export function usePanelDeepLink() {
  const navigate = useNavigate();
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || window.parent === window) {
      return;
    }

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data) || event.data.type !== 'ha-panel-route') {
        return;
      }
      const path = typeof event.data.path === 'string' ? event.data.path : '';
      if (path === lastPathRef.current) {
        return;
      }
      lastPathRef.current = path;
      if (isStandaloneRoute(path)) {
        navigate(buildStandaloneLocation(path), { replace: true });
      }
    };

    window.addEventListener('message', handleMessage);
    window.parent.postMessage({ type: 'ha-panel-request-route' }, window.location.origin);
    return () => window.removeEventListener('message', handleMessage);
  }, [navigate]);
}
