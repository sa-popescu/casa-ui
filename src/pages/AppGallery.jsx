// The app gallery's route. It holds one app, Irrigation, whose workspace is
// put together in src/pages/appGallery/ from the models and cards under
// src/components/apps/irrigation/. This file stays the entry the board loads
// lazily, and keeps the one thing that may live nowhere else: the read of the
// water history with the pasted token.

import React from 'react';
import { IrrigationDashboardView } from './appGallery/IrrigationDashboardView';
import { navigateTo } from './appGallery/navigateTo';
import { normalizeHassUrl } from '../services/haLive';

/**
 * The water meter's history, read from Home Assistant's REST API with the
 * pasted token, for when the connection gave nothing. The token contract
 * (scripts/token-surface-contract.mjs) names this file as the only page that
 * may still send that header, so the read stays here and is handed down.
 * Null at once when there is no address or no token; otherwise a promise of
 * what was read, null when the read failed.
 *
 * @type {import('../components/apps/irrigation/irrigationWorkspaceTypes').IrrigationHistoryFallback}
 */
function fetchWaterHistoryWithPastedToken({ haUrl, haToken, entityId, startTime, endTime }) {
  const normalizedUrl = normalizeHassUrl(haUrl);
  const token = haToken.trim();
  if (!(normalizedUrl && token)) {
    return null;
  }
  const read = async () => {
    let payload = null;
    try {
      const endpoint = new URL(`${normalizedUrl}/api/history/period/${encodeURIComponent(startTime.toISOString())}`);
      endpoint.searchParams.set('filter_entity_id', entityId);
      endpoint.searchParams.set('end_time', endTime.toISOString());
      endpoint.searchParams.set('minimal_response', '1');
      endpoint.searchParams.set('no_attributes', '1');
      endpoint.searchParams.set('significant_changes_only', '0');
      const response = await fetch(endpoint.toString(), {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      });
      if (response.ok) payload = await response.json();
    } catch {
      payload = null;
    }
    return payload;
  };
  return read();
}

/**
 * @typedef {Object} AppGalleryProps
 * @property {boolean=} canConfigureApps
 * @property {string | null=} currentUserId
 * @property {boolean=} suppressBrowserNavigation
 * @property {string=} navigationRoute
 * @property {boolean=} haConnected
 * @property {Record<string, unknown>=} haStates
 * @property {string[]=} haEntityIds
 * @property {string=} haUrl
 * @property {string=} haToken
 * @property {import('../components/dashboard/mainboard/useAdminGuards').HaServiceCaller} [onCallService]
 * @property {(message: Record<string, unknown>, options?: { reportError?: boolean }) => Promise<unknown>} [onCallApi]
 * @property {import('../components/dashboard/mainboard/useAdminGuards').HaRestCaller} [onCallRest]
 * @property {(type: import('../context/NotificationProvider').NotificationType, message: string) => unknown} [onNotify]
 * @property {(path: string) => void} [onNavigate]
 */

/**
 * @param {AppGalleryProps} [props]
 */
export function AppGallery({
  canConfigureApps = false,
  currentUserId = null,
  suppressBrowserNavigation = false,
  navigationRoute = '',
  haConnected = false,
  haStates = {},
  haEntityIds = [],
  haUrl = '',
  haToken = '',
  onCallService,
  onCallApi,
  onCallRest,
  onNotify,
  onNavigate: externalOnNavigate,
} = {}) {
  const handleNavigate = React.useCallback(
    (path) => {
      if (typeof externalOnNavigate === 'function') {
        externalOnNavigate(path);
        return;
      }
      if (suppressBrowserNavigation) {
        return;
      }
      navigateTo(path);
    },
    [externalOnNavigate, suppressBrowserNavigation],
  );

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-transparent">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--ui-bg-canvas)_22%,transparent),transparent_36%,color-mix(in_srgb,var(--ui-bg-grouped)_28%,transparent)_100%)]"
      />

      <IrrigationDashboardView
        canConfigureApps={canConfigureApps}
        currentUserId={currentUserId}
        haConnected={haConnected}
        haStates={haStates}
        haEntityIds={haEntityIds}
        haUrl={haUrl}
        haToken={haToken}
        onCallService={onCallService}
        onCallApi={onCallApi}
        onCallRest={onCallRest}
        onNotify={onNotify}
        navigationRoute={navigationRoute}
        onNavigate={handleNavigate}
        fetchHistoryFallback={fetchWaterHistoryWithPastedToken}
      />
    </div>
  );
}

export default AppGallery;
