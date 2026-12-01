import { describe, expect, it } from 'vitest';
import { buildSettingsHubGroups, type SettingsHubAccess } from './settingsHub';
import { at } from '../../test/must';

const administrator: SettingsHubAccess = {
  manageRooms: true,
  manageSecurity: true,
  maintainSystem: true,
  manageData: true,
  developerMode: true,
  hasProfile: true,
  canChangeAppearance: true,
  panelAvailable: true,
  hasUpdates: true,
  unassignedDeviceCount: 3,
};

// Every capability comes from the same owner/admin check, so a household
// member (and anyone not identified yet) has none of them.
const member: SettingsHubAccess = {
  ...administrator,
  manageRooms: false,
  manageSecurity: false,
  maintainSystem: false,
  manageData: false,
  developerMode: false,
};

describe('buildSettingsHubGroups', () => {
  it('groups an administrator’s rows into home, personal and administration', () => {
    expect(buildSettingsHubGroups(administrator)).toEqual([
      { id: 'home', rows: ['health', 'rooms', 'deviceAreas', 'people', 'attention', 'security'] },
      { id: 'personal', rows: ['profile', 'appearance', 'language', 'thisDevice', 'panel'] },
      {
        id: 'admin',
        rows: ['connection', 'homeAssistant', 'devices', 'entities', 'applianceTypes', 'notifications', 'services', 'system', 'updates', 'data', 'advanced'],
      },
    ]);
  });

  it('shows a member only what they can use, with the installation read-only', () => {
    expect(buildSettingsHubGroups(member)).toEqual([
      { id: 'home', rows: ['health', 'attention', 'notifications'] },
      { id: 'personal', rows: ['profile', 'appearance', 'language', 'thisDevice', 'panel'] },
      { id: 'system', rows: ['connection', 'system'] },
    ]);
  });

  it('keeps the connection for someone not identified yet, so they can connect', () => {
    const signedOut: SettingsHubAccess = { ...member, hasProfile: false };
    const groups = buildSettingsHubGroups(signedOut);
    expect(groups.find((group) => group.id === 'system')?.rows).toContain('connection');
    expect(groups.flatMap((group) => group.rows)).not.toContain('profile');
  });

  it('lists the device-area assistant only while a device is waiting for a room', () => {
    const rows = at(buildSettingsHubGroups({ ...administrator, unassignedDeviceCount: 0 }), 0).rows;
    expect(rows).toEqual(['health', 'rooms', 'people', 'attention', 'security']);
  });

  it('leaves out the rows whose page would have nothing to show', () => {
    const rows = buildSettingsHubGroups({
      ...administrator,
      hasUpdates: false,
      panelAvailable: false,
      canChangeAppearance: false,
    }).flatMap((group) => group.rows);
    expect(rows).not.toContain('updates');
    expect(rows).not.toContain('panel');
    expect(rows).not.toContain('appearance');
    expect(rows).toContain('language');
    expect(rows).toContain('thisDevice');
  });

  it('gives each capability its own rows', () => {
    const rowsFor = (access: Partial<SettingsHubAccess>) =>
      buildSettingsHubGroups({ ...member, ...access }).flatMap((group) => group.rows);

    expect(rowsFor({ manageSecurity: true })).toContain('security');
    expect(rowsFor({ manageData: true })).toContain('data');
    expect(rowsFor({ developerMode: true })).toContain('advanced');
    expect(rowsFor({ manageRooms: true })).toEqual(
      expect.arrayContaining(['rooms', 'deviceAreas', 'people']),
    );
    expect(rowsFor({ manageRooms: true })).not.toContain('devices');
    // The notification rules are administrative: the integration refuses members.
    expect(rowsFor({ maintainSystem: true })).toContain('notifications');
    // A member reads them under My home; an administrator finds them once, under Administration.
    expect(buildSettingsHubGroups(member).find((group) => group.id === 'home')?.rows).toContain('notifications');
    expect(buildSettingsHubGroups(administrator).find((group) => group.id === 'home')?.rows).not.toContain('notifications');
  });
});
