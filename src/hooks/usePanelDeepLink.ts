import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import {
  APP_OPEN_PARAM,
  deliverPanelDeepLink,
  resolveAppOpenParam,
  resolvePanelDeepLink,
} from '../navigation/panelDeepLinks';
import { resolveRuntimeMode } from '../services/runtimeMode';
import { buildStandaloneLocation, isStandaloneRoute } from '../navigation/standaloneRoutes';
import { isRecord } from '../utils/values';

// Opens the view named by a Home Assistant URL below the panel, so
// https://<ha>/casaui/bebe lands directly on the baby monitor, and
// /casaui/ebloc or /casaui/activitate (where a push notification leads) on
// that page (panelDeepLinks.ts).
//
// The parent bridge sends `ha-panel-route` on load and on every route change,
// and answers `ha-panel-request-route`. A path is acted on only the first time
// it arrives, so a repeated message cannot pull the user back into a view they
// have just left. An older bridge never answers, and nothing happens.
export function usePanelDeepLink() {
  const navigate = useNavigate();
  const lastPathRef = useRef<string | null>(null);

  // The installed app: opened by one of its notifications on
  // ?deschide=<what>, or told by the service worker while it was open.
  useEffect(() => {
    if (typeof window === 'undefined' || resolveRuntimeMode() !== 'standalone') {
      return;
    }
    const opened = resolveAppOpenParam(window.location.search);
    if (opened) {
      deliverPanelDeepLink(opened);
      const url = new URL(window.location.href);
      url.searchParams.delete(APP_OPEN_PARAM);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const handleWorkerMessage = (event: MessageEvent<unknown>) => {
      if (!isRecord(event.data) || event.data.type !== 'casaui-open' || typeof event.data.target !== 'string') {
        return;
      }
      const target = resolvePanelDeepLink(`/${event.data.target}`);
      if (target) deliverPanelDeepLink(target);
    };
    worker.addEventListener('message', handleWorkerMessage);
    return () => worker.removeEventListener('message', handleWorkerMessage);
  }, []);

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
        return;
      }
      const target = resolvePanelDeepLink(path);
      if (target) {
        deliverPanelDeepLink(target);
        // Home Assistant's address goes back to /casaui, so the next
        // notification that leads to the same page is a new address and opens
        // it again (the bridge answers with an empty path).
        window.parent.postMessage({ type: 'ha-panel-route-consumed' }, window.location.origin);
      }
    };

    window.addEventListener('message', handleMessage);
    window.parent.postMessage({ type: 'ha-panel-request-route' }, window.location.origin);
    return () => window.removeEventListener('message', handleMessage);
  }, [navigate]);
}
