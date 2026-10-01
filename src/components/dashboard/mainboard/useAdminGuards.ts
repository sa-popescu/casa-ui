import { useCallback, useRef } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaRestMethod } from '../../../hooks/useHaPanelBridgeConnection';
import {
  isDashboardAdministrativeApiMessage,
  isDashboardAdministrativeRestRequest,
  isDashboardRestartService,
  isDashboardSystemMaintenanceService,
  type DashboardSecurityValue,
} from '../../../security/dashboardAccess';

/**
 * The board's calls to Home Assistant, refused on this side when the signed-in
 * user lacks the capability they need. Home Assistant stays the authority;
 * this only stops a request earlier and with a reason the screen can show.
 */

export type AdministrativeAccess = {
  manageRooms: boolean;
  manageAutomations: boolean;
  restartHomeAssistant: boolean;
  manageSystemMaintenance: boolean;
};

export type HaApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<TResponse | null>;

export type HaServiceCaller = (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;

export type HaRestCaller = <TResponse = unknown>(
  method: HaRestMethod,
  path: string,
  data?: Record<string, unknown>,
) => Promise<TResponse>;

export function administrativeAccessFor(security: DashboardSecurityValue): AdministrativeAccess {
  return {
    manageRooms: security.can('manage_rooms'),
    manageAutomations: security.can('manage_automations'),
    restartHomeAssistant: security.can('restart_home_assistant'),
    manageSystemMaintenance: security.can('manage_system_maintenance'),
  };
}

export function useAdminGuards({
  rawCallService,
  rawCallApi,
  rawCallRest,
}: {
  rawCallService: HaServiceCaller;
  rawCallApi: HaApiCaller;
  rawCallRest: HaRestCaller;
}) {
  const { t } = useI18n();
  // Set by the board on every render from the current security value, so a
  // command sent right after a role change is judged by the new role.
  const accessRef = useRef<AdministrativeAccess>({
    manageRooms: false,
    manageAutomations: false,
    restartHomeAssistant: false,
    manageSystemMaintenance: false,
  });

  const callHaService = useCallback<HaServiceCaller>(
    async (domain, service, serviceData) => {
      if (isDashboardRestartService(domain, service) && !accessRef.current.restartHomeAssistant) {
        return false;
      }
      // Updates, host reboot and shutdown, backups: whole-installation actions
      // Home Assistant lets any signed-in user call, so Casa UI refuses them.
      if (isDashboardSystemMaintenanceService(domain, service) && !accessRef.current.manageSystemMaintenance) {
        return false;
      }
      return rawCallService(domain, service, serviceData);
    },
    [rawCallService],
  );

  const callHaApi = useCallback(
    <TResponse = unknown,>(
      message: Record<string, unknown>,
      options?: { reportError?: boolean; throwOnError?: boolean },
    ): Promise<TResponse | null> => {
      if (isDashboardAdministrativeApiMessage(message) && !accessRef.current.manageRooms) {
        if (options?.throwOnError) {
          return Promise.reject(new Error(t('surface.ha.adminPermissionRequired')));
        }
        return Promise.resolve(null);
      }
      return rawCallApi<TResponse>(message, options);
    },
    [rawCallApi, t],
  );

  // The one entry point for the REST channel. Which transport answers - the
  // panel bridge or the direct connection - is decided by the active
  // connection, so callers never have to know which one they got.
  const callHaRest = useCallback(
    <TResponse = unknown,>(
      method: HaRestMethod,
      path: string,
      data?: Record<string, unknown>,
    ): Promise<TResponse> => {
      if (isDashboardAdministrativeRestRequest(method, path) && !accessRef.current.manageAutomations) {
        return Promise.reject(new Error(t('surface.ha.adminPermissionRequired')));
      }
      return rawCallRest<TResponse>(method, path, data);
    },
    [rawCallRest, t],
  );

  return { accessRef, callHaService, callHaApi, callHaRest };
}
