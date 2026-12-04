import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { HaConnectionStatus } from '../hooks/useHaLiveConnection';
import { DIGI_MESSAGE_TYPES } from '../services/digiProtocol';
import { EBLOC_MESSAGE_TYPES } from '../services/eblocProtocol';
import { HA_ADMIN_MESSAGE_TYPES } from '../services/haAdminProtocol';
import { VEHICLES_MESSAGE_TYPES } from '../services/vehiclesProtocol';
import { HA_COLLECTION_WRITE_TYPES } from '../services/haCollectionsProtocol';

export type DashboardIdentityStatus = 'resolving' | 'authenticated' | 'unavailable';

export type DashboardCapability =
  | 'edit_dashboard'
  | 'manage_rooms'
  | 'manage_security_config'
  | 'manage_automations'
  | 'download_backup'
  | 'restore_backup'
  | 'reset_dashboard'
  | 'developer_mode'
  | 'restart_home_assistant'
  | 'manage_system_maintenance';

export type DashboardAccessUser = {
  id: string;
  isOwner?: boolean;
  isAdmin?: boolean;
};

export type AccessDecision = {
  allowed: boolean;
  reason?: 'identity_resolving' | 'identity_unavailable' | 'admin_required';
};

export type DashboardSecurityValue = {
  identityStatus: DashboardIdentityStatus;
  user: DashboardAccessUser | null;
  decisions: Record<DashboardCapability, AccessDecision>;
  can: (capability: DashboardCapability) => boolean;
};

const ALL_CAPABILITIES: DashboardCapability[] = [
  'edit_dashboard',
  'manage_rooms',
  'manage_security_config',
  'manage_automations',
  'download_backup',
  'restore_backup',
  'reset_dashboard',
  'developer_mode',
  'restart_home_assistant',
  'manage_system_maintenance',
];

const ADMINISTRATIVE_API_TYPES = new Set([
  'config/area_registry/create',
  'config/area_registry/update',
  'config/area_registry/delete',
  'config/floor_registry/create',
  'config/floor_registry/update',
  'config/floor_registry/reorder',
  'config/floor_registry/delete',
  'config/device_registry/update',
  'config/entity_registry/update',
  'config/entity_registry/remove',
  // The dashboard reset marker, the one key Casa UI still writes there.
  'frontend/set_system_data',
  // The integration's compare-and-set write of the shared documents,
  // admin-only on its side too (custom_components/casaui/shared_store.py).
  'casaui/config/set',
  // Not a mutation, but the client error reports of the whole house are read
  // by administrators only (custom_components/casaui/client_log.py).
  'casaui/client_log/list',
  // Changing the house modes; reading and activating them is for everyone
  // (custom_components/casaui/house_modes.py).
  'casaui/modes/set',
  // Dropping a deleted consumable's dates; saying one was replaced is for
  // everyone who may control the house (custom_components/casaui/consumables.py).
  'casaui/consumables/forget',
  // Home Assistant's own settings: every command is administrators only on
  // the integration's side too (custom_components/casaui/ha_admin.py).
  ...HA_ADMIN_MESSAGE_TYPES,
  // The e-bloc.ro apartments: administrators only on the integration's side
  // too (custom_components/casaui/ebloc_ws.py).
  ...EBLOC_MESSAGE_TYPES,
  // The DIGI accounts: administrators only on the integration's side too
  // (custom_components/casaui/digi_ws.py).
  ...DIGI_MESSAGE_TYPES,
  // The cars' papers: administrators only on the integration's side too
  // (custom_components/casaui/vehicles.py).
  ...VEHICLES_MESSAGE_TYPES,
  // Creating, changing and deleting helpers, zones and people, and the
  // general settings: Home Assistant refuses them to non-administrators too.
  ...HA_COLLECTION_WRITE_TYPES,
]);

export function isDashboardAdministrativeApiMessage(message: Record<string, unknown>) {
  return typeof message.type === 'string' && ADMINISTRATIVE_API_TYPES.has(message.type);
}

// Every method of the automation config view is @require_admin on the Home
// Assistant side, reads included, so the whole route family is administrative
// here too. Home Assistant stays the authority; this only stops the request
// earlier and with a message the workspace can explain.
const ADMINISTRATIVE_REST_PREFIX = 'config/automation/config/';

export function isDashboardAdministrativeRestRequest(method: string, path: string) {
  const normalizedMethod = method.trim().toUpperCase();
  if (normalizedMethod !== 'GET' && normalizedMethod !== 'POST' && normalizedMethod !== 'DELETE') {
    return false;
  }
  return path.startsWith(ADMINISTRATIVE_REST_PREFIX);
}

// Stopping Home Assistant is gated like restarting it: either takes the whole
// house offline, and stop does not even come back by itself.
export function isDashboardRestartService(domain: string, service: string) {
  const action = service.trim().toLowerCase();
  return domain.trim().toLowerCase() === 'homeassistant' && (action === 'restart' || action === 'stop');
}

// Installing or skipping an update, rebooting or shutting down the host and
// taking or restoring a backup change the whole installation, not one device.
// Home Assistant lets any signed-in user call these services on any entity, so
// Casa UI refuses them itself unless the user holds manage_system_maintenance.
// The backup family is listed for both the backup integration and the
// Supervisor, because an install exposes one or the other.
const SYSTEM_MAINTENANCE_SERVICES = new Set([
  'update.install',
  'update.skip',
  'hassio.host_reboot',
  'hassio.host_shutdown',
  'backup.create',
  'backup.create_automatic',
  'hassio.backup_full',
  'hassio.backup_partial',
  'hassio.restore_full',
  'hassio.restore_partial',
]);

export function isDashboardSystemMaintenanceService(domain: string, service: string) {
  return SYSTEM_MAINTENANCE_SERVICES.has(`${domain.trim().toLowerCase()}.${service.trim().toLowerCase()}`);
}

export function resolveDashboardIdentityStatus(params: {
  haStatus: HaConnectionStatus;
  user: DashboardAccessUser | null;
}): DashboardIdentityStatus {
  if (params.haStatus === 'connected' && params.user) {
    return 'authenticated';
  }
  if (params.haStatus === 'connecting' || (params.haStatus === 'connected' && !params.user)) {
    return 'resolving';
  }
  return 'unavailable';
}

export function resolveDashboardAccessDecision(params: {
  capability: DashboardCapability;
  identityStatus: DashboardIdentityStatus;
  user: DashboardAccessUser | null;
}): AccessDecision {
  if (params.identityStatus === 'resolving') {
    return { allowed: false, reason: 'identity_resolving' };
  }
  if (params.identityStatus !== 'authenticated' || !params.user) {
    return { allowed: false, reason: 'identity_unavailable' };
  }
  if (params.user.isOwner || params.user.isAdmin) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'admin_required' };
}

export function createDashboardSecurityValue(params: {
  haStatus: HaConnectionStatus;
  user: DashboardAccessUser | null;
}): DashboardSecurityValue {
  const identityStatus = resolveDashboardIdentityStatus(params);
  const decisions = Object.fromEntries(
    ALL_CAPABILITIES.map((capability) => [
      capability,
      resolveDashboardAccessDecision({
        capability,
        identityStatus,
        user: params.user,
      }),
    ]),
  ) as Record<DashboardCapability, AccessDecision>;

  return {
    identityStatus,
    user: params.user,
    decisions,
    can: (capability) => decisions[capability].allowed,
  };
}

const fallbackSecurityValue = createDashboardSecurityValue({
  haStatus: 'disconnected',
  user: null,
});

const DashboardSecurityContext = createContext<DashboardSecurityValue>(fallbackSecurityValue);

export function DashboardSecurityProvider({
  value,
  children,
}: {
  value: DashboardSecurityValue;
  children: ReactNode;
}) {
  const stableValue = useMemo(() => value, [value]);
  return <DashboardSecurityContext.Provider value={stableValue}>{children}</DashboardSecurityContext.Provider>;
}

export function useDashboardSecurity() {
  return useContext(DashboardSecurityContext);
}
