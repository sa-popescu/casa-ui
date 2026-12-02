// The rows Casa UI's Settings can show, and what this person may see. Which
// category each row sits in is settingsCategories.ts; what each row says is
// hub/hubRowsModel.ts.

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
