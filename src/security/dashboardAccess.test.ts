import { describe, expect, it } from 'vitest';
import {
  createDashboardSecurityValue,
  isDashboardAdministrativeApiMessage,
  isDashboardAdministrativeRestRequest,
  isDashboardRestartService,
  isDashboardSystemMaintenanceService,
  type DashboardCapability,
} from './dashboardAccess';

const STRUCTURAL_CAPABILITIES: DashboardCapability[] = [
  'edit_dashboard', 'manage_rooms', 'manage_security_config', 'manage_automations',
  'download_backup', 'restore_backup', 'reset_dashboard', 'developer_mode',
  'restart_home_assistant', 'manage_system_maintenance',
];

describe('dashboard capability policy', () => {
  it.each([
    ['owner', { id: 'owner', isOwner: true }],
    ['admin', { id: 'admin', isAdmin: true }],
  ])('allows every structural capability to an authenticated %s', (_label, user) => {
    const security = createDashboardSecurityValue({ haStatus: 'connected', user });
    expect(STRUCTURAL_CAPABILITIES.every((capability) => security.can(capability))).toBe(true);
  });

  it('denies structural actions to a limited HA user', () => {
    const security = createDashboardSecurityValue({ haStatus: 'connected', user: { id: 'limited' } });
    expect(STRUCTURAL_CAPABILITIES.every((capability) => !security.can(capability))).toBe(true);
    expect(security.decisions.edit_dashboard.reason).toBe('admin_required');
  });

  it.each(['connecting', 'disconnected', 'error'] as const)(
    'fails closed while identity is %s',
    (haStatus) => {
      const security = createDashboardSecurityValue({ haStatus, user: null });
      expect(security.can('edit_dashboard')).toBe(false);
      expect(security.can('restore_backup')).toBe(false);
    },
  );

  it('denies every capability while Home Assistant is disconnected', () => {
    const security = createDashboardSecurityValue({ haStatus: 'disconnected', user: null });
    expect(STRUCTURAL_CAPABILITIES.every((capability) => !security.can(capability))).toBe(true);
    expect(security.decisions.edit_dashboard.reason).toBe('identity_unavailable');
  });

  it('classifies administrative mutations separately from reads and entity commands', () => {
    expect(isDashboardAdministrativeApiMessage({ type: 'config/area_registry/update' })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'frontend/set_system_data' })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'frontend/get_system_data' })).toBe(false);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/config/set' })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/config/get' })).toBe(false);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/client_log/list' })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/client_log/report' })).toBe(false);
    expect(isDashboardAdministrativeApiMessage({ type: 'config/area_registry/list' })).toBe(false);
    expect(isDashboardRestartService('homeassistant', 'restart')).toBe(true);
    expect(isDashboardRestartService('homeassistant', 'update_entity')).toBe(false);
  });

  it('classifies updates, host power and backups as system maintenance', () => {
    for (const [domain, service] of [
      ['update', 'install'],
      ['update', 'skip'],
      ['hassio', 'host_reboot'],
      ['hassio', 'host_shutdown'],
      ['backup', 'create'],
      ['hassio', 'backup_full'],
      [' Update ', 'INSTALL'],
    ] satisfies [string, string][]) {
      expect(isDashboardSystemMaintenanceService(domain, service)).toBe(true);
    }
    // Refreshing sensors and restarting Home Assistant are judged elsewhere.
    expect(isDashboardSystemMaintenanceService('homeassistant', 'update_entity')).toBe(false);
    expect(isDashboardSystemMaintenanceService('homeassistant', 'restart')).toBe(false);
    expect(isDashboardSystemMaintenanceService('light', 'turn_on')).toBe(false);
  });

  it('grants system maintenance only to a verified owner or administrator', () => {
    const member = createDashboardSecurityValue({ haStatus: 'connected', user: { id: 'household-member' } });
    expect(member.can('manage_system_maintenance')).toBe(false);
    expect(member.decisions.manage_system_maintenance.reason).toBe('admin_required');

    const owner = createDashboardSecurityValue({ haStatus: 'connected', user: { id: 'o', isOwner: true } });
    expect(owner.can('manage_system_maintenance')).toBe(true);

    const resolving = createDashboardSecurityValue({ haStatus: 'connecting', user: null });
    expect(resolving.can('manage_system_maintenance')).toBe(false);
  });

  it('treats the whole automation config route as administrative', () => {
    // Home Assistant makes every method of that view @require_admin, reads
    // included, so nothing about it is available to a household member.
    for (const method of ['GET', 'POST', 'DELETE']) {
      expect(isDashboardAdministrativeRestRequest(method, 'config/automation/config/hall_m1')).toBe(true);
    }
    expect(isDashboardAdministrativeRestRequest('PUT', 'config/automation/config/hall_m1')).toBe(false);
    expect(isDashboardAdministrativeRestRequest('GET', 'config/script/config/hall_m1')).toBe(false);
  });

  it('refuses an automation write to a household member who is not an administrator', () => {
    const member = createDashboardSecurityValue({
      haStatus: 'connected',
      user: { id: 'household-member' },
    });
    expect(member.can('manage_automations')).toBe(false);
    expect(member.decisions.manage_automations.reason).toBe('admin_required');

    const admin = createDashboardSecurityValue({ haStatus: 'connected', user: { id: 'a', isAdmin: true } });
    expect(admin.can('manage_automations')).toBe(true);
  });
});
