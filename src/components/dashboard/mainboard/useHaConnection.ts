import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useHaLiveConnection } from '../../../hooks/useHaLiveConnection';
import { useHaPanelBridgeConnection } from '../../../hooks/useHaPanelBridgeConnection';
import { useHaIdentityRevalidation } from '../../../hooks/useHaIdentityRevalidation';
import { createDashboardSecurityValue } from '../../../security/dashboardAccess';
import { createHaRegistryService, type HaRegistryEventSource } from '../../../services/haRegistryService';
import { publishDirectCameraConnection } from '../../../services/liveCamera/cameraConnection';
import { resolveRuntimeMode } from '../../../services/runtimeMode';
import { administrativeAccessFor, useAdminGuards, type HaApiCaller } from './useAdminGuards';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => string;

type LanguageApiCall = (message: Record<string, unknown>, options?: { reportError?: boolean }) => Promise<unknown>;

/** The language a Home Assistant user reads in: their profile's, else the server's; null when neither says. */
export async function readHomeAssistantLanguage(callApi: LanguageApiCall): Promise<string | null> {
  const textOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  try {
    const userData = (await callApi({ type: 'frontend/get_user_data', key: 'language' }, { reportError: false })) as
      | { value?: { language?: unknown } | null }
      | null;
    const own = textOf(userData?.value?.language);
    if (own) return own;
  } catch {
    // An older server or a refused key: the server's language still tells.
  }
  try {
    const config = (await callApi({ type: 'get_config' }, { reportError: false })) as { language?: unknown } | null;
    return textOf(config?.language);
  } catch {
    return null;
  }
}

/**
 * The board's connection to Home Assistant: the panel bridge when Casa UI runs
 * inside the Home Assistant panel, the direct websocket otherwise. Everything
 * above talks to whichever is active through the same guarded calls, reads
 * states from its store and registries from the one registry service.
 */
export function useHaConnection({
  profileHaUrl,
  haToken,
  addNotification,
  removeNotification,
}: {
  profileHaUrl: string;
  haToken: string;
  addNotification: Notify;
  removeNotification: (id: string) => void;
}) {
  const { setHomeAssistantLocale } = useI18n();
  const webSocketHaConnection = useHaLiveConnection({ url: profileHaUrl, token: haToken });
  const panelHaBridgeConnection = useHaPanelBridgeConnection();
  const isHaManagedByParent = panelHaBridgeConnection.isManagedByParent;
  const activeHaConnection = isHaManagedByParent ? panelHaBridgeConnection : webSocketHaConnection;
  const haUrl = isHaManagedByParent ? panelHaBridgeConnection.hassUrl || profileHaUrl : profileHaUrl;
  const haStatus = activeHaConnection.status;
  const isHaConnected = haStatus === 'connected';

  const { accessRef, callHaService, callHaApi, callHaRest } = useAdminGuards({
    rawCallService: activeHaConnection.callService,
    rawCallApi: activeHaConnection.callApi,
    rawCallRest: activeHaConnection.callRest,
  });

  // The panel hands Home Assistant's language over; a direct connection (the
  // installed app) asks for it: the user's own choice, else the server's.
  const [directLocale, setDirectLocale] = useState<string | null>(null);
  useEffect(() => {
    if (isHaManagedByParent || !isHaConnected) return;
    let cancelled = false;
    void readHomeAssistantLanguage(callHaApi).then((language) => {
      if (!cancelled) setDirectLocale(language);
    });
    return () => {
      cancelled = true;
    };
  }, [callHaApi, isHaConnected, isHaManagedByParent]);
  useEffect(() => {
    if (isHaManagedByParent) setHomeAssistantLocale(panelHaBridgeConnection.locale);
    else if (directLocale) setHomeAssistantLocale(directLocale);
  }, [directLocale, isHaManagedByParent, panelHaBridgeConnection.locale, setHomeAssistantLocale]);
  // The installed app's baby monitor and camera viewer play through this
  // connection (see cameraConnection.ts); the panel's go through the bridge.
  const directStore = webSocketHaConnection.store;
  useEffect(() => {
    if (isHaManagedByParent || resolveRuntimeMode() !== 'standalone') return;
    publishDirectCameraConnection({
      hassUrl: haUrl || window.location.origin,
      connected: isHaConnected,
      store: directStore,
      callApi: callHaApi,
      callService: callHaService,
    });
  }, [callHaApi, callHaService, directStore, haUrl, isHaConnected, isHaManagedByParent]);
  useEffect(() => () => publishDirectCameraConnection(null), []);

  const haCurrentUser = useHaIdentityRevalidation({
    isConnected: isHaConnected,
    callApi: callHaApi,
  });
  const dashboardSecurity = useMemo(
    () => createDashboardSecurityValue({ haStatus, user: haCurrentUser }),
    [haCurrentUser, haStatus],
  );
  // Assigned while rendering, as the guarded calls read it on their next call.
  accessRef.current = administrativeAccessFor(dashboardSecurity);

  const [registries] = useState(() => createHaRegistryService());
  const registryEvents: HaRegistryEventSource | null = activeHaConnection.capabilities.registryEvents
    ? activeHaConnection.subscribeRegistryEvents
    : null;
  useRegistryConnection(registries, isHaConnected, callHaApi, registryEvents);

  useConnectionNotices(haStatus, addNotification, removeNotification);

  return {
    store: activeHaConnection.store,
    registries,
    haStatus,
    haError: activeHaConnection.error,
    haAreas: activeHaConnection.haAreas,
    isHaConnected,
    // What the active connection is and what it can do. A feature asks these,
    // not whether Casa UI sits in the panel.
    transportKind: activeHaConnection.kind,
    capabilities: activeHaConnection.capabilities,
    bridgeProtocolVersion: panelHaBridgeConnection.bridgeProtocolVersion,
    isHaManagedByParent,
    panelBridge: panelHaBridgeConnection,
    haUrl,
    connectHa: activeHaConnection.connect,
    disconnectHa: activeHaConnection.disconnect,
    callHaService,
    callHaApi,
    callHaRest,
    haCurrentUser,
    dashboardSecurity,
  };
}

export type HaConnection = ReturnType<typeof useHaConnection>;

// Loads the registries once per connection and keeps them current; they are
// forgotten when the connection goes, as the board did with its own copy.
function useRegistryConnection(
  registries: ReturnType<typeof createHaRegistryService>,
  isConnected: boolean,
  callApi: HaApiCaller,
  events: HaRegistryEventSource | null,
) {
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  useEffect(() => {
    if (!isConnected) {
      registries.disconnect();
      return;
    }
    registries.connect({
      callApi: (message, options) => callApiRef.current(message, options),
      events,
    });
  }, [events, isConnected, registries]);
  useEffect(() => () => registries.disconnect(), [registries]);
}

// A notice while Home Assistant reconnects, and one when it is lost for good.
// A recovery is the expected outcome and leaves no notice of its own, so a
// connection that flaps does not fill the inbox with "reconnected" entries.
export function useConnectionNotices(
  haStatus: ReturnType<typeof useHaPanelBridgeConnection>['status'],
  addNotification: Notify,
  removeNotification: (id: string) => void,
) {
  const { t } = useI18n();
  const previousHaStatusRef = useRef<typeof haStatus | null>(null);
  const reconnectToastIdRef = useRef<string | null>(null);
  const reconnectInFlightRef = useRef(false);
  const hadSuccessfulConnectionRef = useRef(false);

  useEffect(() => {
    const previousStatus = previousHaStatusRef.current;
    const reconnectToastId = reconnectToastIdRef.current;

    if (haStatus === 'connecting' || haStatus === 'reconnecting') {
      const isReconnecting =
        haStatus === 'reconnecting' ||
        previousStatus === 'connected' ||
        previousStatus === 'error' ||
        (previousStatus === 'disconnected' && hadSuccessfulConnectionRef.current);

      if (isReconnecting) {
        reconnectInFlightRef.current = true;
        if (reconnectToastId) {
          removeNotification(reconnectToastId);
        }
        reconnectToastIdRef.current = addNotification('warning', t('surface.ha.reconnecting'));
      }
    }

    if (haStatus === 'connected') {
      hadSuccessfulConnectionRef.current = true;
      // Back to normal: clear the "reconnecting" notice and leave nothing in
      // its place. A persistent "reconnected" entry added here was piling up
      // one line per blip, which is what filled the Activity inbox.
      if (reconnectToastId) {
        removeNotification(reconnectToastId);
        reconnectToastIdRef.current = null;
      }
      reconnectInFlightRef.current = false;
    }

    if (haStatus === 'error' || haStatus === 'offline' || haStatus === 'reauth_required') {
      if (reconnectToastId) {
        removeNotification(reconnectToastId);
        reconnectToastIdRef.current = null;
      }
      if (reconnectInFlightRef.current || haStatus === 'reauth_required') {
        addNotification(
          'alert',
          haStatus === 'reauth_required'
            ? t('surface.ha.sessionExpired')
            : t('surface.ha.reconnectFailed'),
        );
        reconnectInFlightRef.current = false;
      }
    }

    if (haStatus === 'disconnected' && reconnectToastId) {
      removeNotification(reconnectToastId);
      reconnectToastIdRef.current = null;
    }

    previousHaStatusRef.current = haStatus;
    // The translator is left out on purpose, as it was: a language change must
    // not replay the last connection toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addNotification, haStatus, removeNotification]);
}
