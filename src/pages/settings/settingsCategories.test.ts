import { describe, expect, it } from 'vitest';
import {
  buildSettingsCategories,
  settingsBackTarget,
  settingsCategoryOfPage,
  settingsCategoryOfRoute,
  type SettingsCategory,
  type SettingsCategoryAccess,
} from './settingsCategories';
import { resolveSettingsPagePath } from './settingsRoutes';

const administrator: SettingsCategoryAccess = {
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
  houseModes: true,
  haAdmin: true,
  addonsAvailable: true,
};

// Every capability comes from the same owner/admin check, so a household
// member (and anyone not identified yet) has none of them.
const member: SettingsCategoryAccess = {
  ...administrator,
  manageRooms: false,
  manageSecurity: false,
  maintainSystem: false,
  manageData: false,
  developerMode: false,
  haAdmin: false,
};

// Each category with the names of its entries, to read at a glance.
function outline(categories: SettingsCategory[]) {
  return Object.fromEntries(
    categories.map((category) => [
      category.id,
      category.items.map((item) =>
        item.kind === 'hub' ? item.row : item.kind === 'ha' ? `ha:${item.page}` : item.kind === 'haEmbed' ? `embed:${item.key}` : item.path,
      ),
    ]),
  );
}

describe('buildSettingsCategories', () => {
  it('puts Casa UI’s and Home Assistant’s settings side by side, by what they are for', () => {
    expect(outline(buildSettingsCategories(administrator))).toEqual({
      home: ['rooms', 'deviceAreas', 'modes', 'security', 'ha:zones', 'ha:energy'],
      devices: ['ha:integrations', 'devices', 'entities', 'applianceTypes', 'services', 'ha:addons'],
      automations: ['/automations', 'ha:scenes', 'ha:scripts', 'ha:helpers', 'embed:automations'],
      alerts: ['attention', 'notifications', 'ha:notifications'],
      people: ['people', 'ha:people', 'ha:users'],
      personal: ['appearance', 'language', 'thisDevice', 'panel'],
      system: ['connection', 'system', 'updates', 'ha:backups', 'data', 'ha:supervisor', 'ha:repairs', 'ha:log'],
      advanced: [
        'ha:general',
        'ha:network',
        'ha:voice',
        'ha:developer-tools',
        'embed:dashboards',
        'embed:full-log',
        'embed:all',
        'advanced',
      ],
    });
  });

  it('shows a member only what they can use, and no empty category', () => {
    expect(outline(buildSettingsCategories(member))).toEqual({
      home: ['modes'],
      alerts: ['attention', 'notifications'],
      personal: ['appearance', 'language', 'thisDevice', 'panel'],
      system: ['connection', 'system'],
    });
  });

  it('keeps the connection for someone not identified yet, so they can connect', () => {
    const categories = buildSettingsCategories({ ...member, hasProfile: false, houseModes: false });
    expect(outline(categories).system).toContain('connection');
  });

  it('leaves out what this installation does not have', () => {
    const outlined = outline(
      buildSettingsCategories({
        ...administrator,
        unassignedDeviceCount: 0,
        hasUpdates: false,
        panelAvailable: false,
        canChangeAppearance: false,
        addonsAvailable: false,
      }),
    );
    expect(outlined.home).not.toContain('deviceAreas');
    expect(outlined.system).not.toContain('updates');
    expect(outlined.personal).toEqual(['language', 'thisDevice']);
    expect(outlined.devices).not.toContain('ha:addons');
  });
});

describe('the category addresses', () => {
  it('opens a known category and nothing else', () => {
    expect(settingsCategoryOfRoute('/settings/section/devices')).toBe('devices');
    expect(settingsCategoryOfRoute('/settings/section/nope')).toBeNull();
    expect(resolveSettingsPagePath('/settings/section/system')).toBe('/settings/section/system');
    expect(resolveSettingsPagePath('/settings/section/nope')).toBe('/settings');
  });

  it('knows the category each page is in', () => {
    expect(settingsCategoryOfPage('/settings/language')).toBe('personal');
    expect(settingsCategoryOfPage('/settings/devices')).toBe('devices');
    expect(settingsCategoryOfPage('/settings/ha/integrations')).toBe('devices');
    expect(settingsCategoryOfPage('/settings/ha/log')).toBe('system');
    expect(settingsCategoryOfPage('/settings/ha/open/dashboards')).toBe('advanced');
    expect(settingsCategoryOfPage('/settings/health')).toBeNull();
  });

  it('sends a page’s way back to its category, and every other address where it was going', () => {
    expect(settingsBackTarget('/settings/language', '/settings')).toBe('/settings/section/personal');
    expect(settingsBackTarget('/settings/ha/integrations', '/settings/ha')).toBe('/settings/section/devices');
    expect(settingsBackTarget('/settings/ha/open/automations', '/settings/ha')).toBe('/settings/section/automations');
    // A page outside every category, and the category itself, go where they asked.
    expect(settingsBackTarget('/settings/health', '/settings')).toBe('/settings');
    expect(settingsBackTarget('/settings/section/home', '/settings')).toBe('/settings');
    expect(settingsBackTarget('/settings/ha', '/settings')).toBe('/settings');
    // Not a way back.
    expect(settingsBackTarget('/settings/ha/integrations', '/settings/ha/add-integration')).toBe('/settings/ha/add-integration');
  });
});
