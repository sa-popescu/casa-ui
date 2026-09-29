import { describe, expect, it } from 'vitest';
import { buildSettingsHubGroups, type SettingsHubAccess } from './settingsHub';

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
      { id: 'home', rows: ['rooms', 'deviceAreas', 'people', 'attention', 'security'] },
      { id: 'personal', rows: ['profile', 'appearance', 'language', 'panel'] },
      {
        id: 'admin',
        rows: ['connection', 'devices', 'entities', 'system', 'updates', 'data', 'advanced'],
      },
    ]);
  });

  it('shows a member only what they can use, with the installation read-only', () => {
    expect(buildSettingsHubGroups(member)).toEqual([
      { id: 'home', rows: ['attention'] },
      { id: 'personal', rows: ['profile', 'appearance', 'language', 'panel'] },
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
    const rows = buildSettingsHubGroups({ ...administrator, unassignedDeviceCount: 0 })[0].rows;
    expect(rows).toEqual(['rooms', 'people', 'attention', 'security']);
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
  });
});
