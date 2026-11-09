/**
 * Keeps the Consumption page on its overview: the shell leaves its detail
 * layout, and an old detail address is rewritten to the overview's.
 */
import React from 'react';
import { isConsumptionDetailHref, resolveOverviewRoute } from './consumptionRoutes';

export function useConsumptionOverviewRoute({
  onDetailViewChange,
  suppressBrowserNavigation,
}: {
  onDetailViewChange?: (isDetailView: boolean) => void;
  suppressBrowserNavigation: boolean;
}) {
  // The page has no drill-down any more, so the surrounding shell must never
  // stay in its immersive detail layout.
  React.useEffect(() => {
    onDetailViewChange?.(false);
  }, [onDetailViewChange]);

  React.useEffect(() => {
    if (typeof window === 'undefined' || suppressBrowserNavigation) {
      return;
    }
    if (!isConsumptionDetailHref(window.location.href)) {
      return;
    }
    const overviewRoute = resolveOverviewRoute(window.location.href);
    try {
      window.history.replaceState({}, '', overviewRoute);
    } catch (error) {
      // A blocked history write only costs the tidy URL; the overview still
      // renders, so there is nothing to recover from beyond saying so.
      console.warn('Could not rewrite a stale consumption detail URL.', error);
    }
  }, [suppressBrowserNavigation]);
}
