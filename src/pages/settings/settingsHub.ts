// Which rows the Settings hub lists, grouped the way phone settings are:
// the home, the person using this device, and the installation. Kept apart
// from the page so the permission rules can be tested without rendering it.

export type SettingsHubGroupId = 'home' | 'personal' | 'admin' | 'system';

export type SettingsHubRowId =
  | 'health'
  | 'rooms'
  | 'deviceAreas'
  | 'people'
  | 'modes'
  | 'attention'
  | 'security'
  | 'profile'
  | 'appearance'
  | 'language'
  | 'thisDevice'
  | 'panel'
  | 'connection'
  | 'devices'
  | 'entities'
  | 'applianceTypes'
  | 'notifications'
  | 'services'
  | 'homeAssistant'
  | 'system'
  | 'updates'
  | 'data'
  | 'advanced';

export type SettingsHubAccess = {
  /** manage_rooms: rooms, floors, device areas and the people page. */
  manageRooms: boolean;
  /** manage_security_config: the Security page's shared settings. */
  manageSecurity: boolean;
  /** manage_system_maintenance: the installation's registry and updates. */
  maintainSystem: boolean;
  /** download_backup, restore_backup or reset_dashboard. */
  manageData: boolean;
  /** developer_mode: the Advanced page. */
  developerMode: boolean;
  /** The signed-in person is known, so there is a profile to open. */
  hasProfile: boolean;
  /** The page was given a way to change the theme. */
  canChangeAppearance: boolean;
  /** Casa UI runs inside Home Assistant, where the panel preferences apply. */
  panelAvailable: boolean;
  /** Home Assistant exposes at least one update entity. */
  hasUpdates: boolean;
  unassignedDeviceCount: number;
  /** The house modes can be read here (connected to Home Assistant); everyone sees them. */
  houseModes?: boolean;
};

export type SettingsHubGroup = {
  id: SettingsHubGroupId;
  rows: SettingsHubRowId[];
};

// Rows only an administrator sees. A group made only of the others is the
// member's read-only view of the installation, titled accordingly.
const ADMINISTRATIVE_ROWS: ReadonlySet<SettingsHubRowId> = new Set([
  'homeAssistant',
  'devices',
  'entities',
  'applianceTypes',
  'notifications',
  'services',
  'updates',
  'data',
  'advanced',
]);

export function buildSettingsHubGroups(access: SettingsHubAccess): SettingsHubGroup[] {
  // What in the house needs attention, first, and for everyone: a member
  // reads it, only the Updates window's actions need an administrator.
  const home: SettingsHubRowId[] = ['health'];
  if (access.manageRooms) {
    home.push('rooms');
    if (access.unassignedDeviceCount > 0) home.push('deviceAreas');
    home.push('people');
  }
  // Everyone sees the house modes; only an administrator edits them.
  if (access.houseModes) home.push('modes');
  // Everyone sees the alert preferences; a member reads them without editing.
  home.push('attention');
  // A member reads the push notification rules here; an administrator edits
  // them under Administration.
  if (!access.maintainSystem) home.push('notifications');
  if (access.manageSecurity) home.push('security');

  const personal: SettingsHubRowId[] = [];
  if (access.hasProfile) personal.push('profile');
  if (access.canChangeAppearance) personal.push('appearance');
  personal.push('language');
  // This browser as a screen of the house, and wall tablet mode: both live on
  // the Dispozitive page now, with the other screens; the row leads there.
  personal.push('thisDevice');
  if (access.panelAvailable) personal.push('panel');

  // The connection stays for everyone: without it nobody can be identified,
  // and every capability above is then off.
  const installation: SettingsHubRowId[] = ['connection'];
  // Home Assistant's own settings inside Casa UI: administrators only.
  if (access.maintainSystem) installation.push('homeAssistant');
  if (access.maintainSystem) installation.push('devices', 'entities');
  // The kinds of appliance and how Casa UI recognises them: on the Dispozitive page; the row leads there.
  if (access.maintainSystem) installation.push('applianceTypes');
  // The push notification rules the integration runs: administrators only.
  if (access.maintainSystem) installation.push('notifications');
  // Accounts and services: the outside accounts the integration reads for the
  // house (e-bloc.ro, later utilities), each provider in its own page there.
  if (access.maintainSystem) installation.push('services');
  installation.push('system');
  if (access.maintainSystem && access.hasUpdates) installation.push('updates');
  if (access.manageData) installation.push('data');
  if (access.developerMode) installation.push('advanced');
  const isAdministration = installation.some((row) => ADMINISTRATIVE_ROWS.has(row));

  const groups: SettingsHubGroup[] = [
    { id: 'home', rows: home },
    { id: 'personal', rows: personal },
    { id: isAdministration ? 'admin' : 'system', rows: installation },
  ];
  return groups.filter((group) => group.rows.length > 0);
}
