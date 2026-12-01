import { describe, expect, it } from 'vitest';
import { resolveSettingsPagePath } from '../settingsRoutes';
import { HA_EMBEDDED_PAGES, haAddonRoute, haEditorRoute, haEmbeddedPageRoute, haSettingsPageRoute, resolveHaSettingsLocation } from './haSettingsRoutes';

describe('Home Assistant settings addresses', () => {
  it('opens the hub, each page and each listed Home Assistant page', () => {
    expect(resolveHaSettingsLocation('/settings/ha')).toEqual({ kind: 'hub' });
    expect(resolveHaSettingsLocation(haSettingsPageRoute('backups'))).toEqual({ kind: 'page', page: 'backups' });
    const embed = resolveHaSettingsLocation(haEmbeddedPageRoute('developer-tools'));
    expect(embed?.kind === 'embed' ? embed.page.path : null).toBe('/developer-tools/state');
  });

  it('opens nothing else in the frame', () => {
    for (const path of ['/settings/ha/open/', '/settings/ha/open/..%2Fcasaui', '/settings/ha/open/https:', '/settings/ha/zha']) {
      expect(resolveHaSettingsLocation(path)).toBeNull();
      expect(resolveSettingsPagePath(path)).toBe('/settings');
    }
  });

  it('frames only Home Assistant pages, never Casa UI itself', () => {
    for (const page of HA_EMBEDDED_PAGES) {
      expect(page.path).toMatch(/^\/(config|hassio|developer-tools)\//);
      expect(resolveSettingsPagePath(haEmbeddedPageRoute(page.key))).toBe(haEmbeddedPageRoute(page.key));
    }
  });

  it('opens an add-on and its web interface, by a plain slug only', () => {
    expect(resolveHaSettingsLocation(haSettingsPageRoute('addons'))).toEqual({ kind: 'page', page: 'addons' });
    expect(resolveHaSettingsLocation(haAddonRoute('core_mosquitto'))).toEqual({ kind: 'addon', slug: 'core_mosquitto', open: false });
    expect(resolveHaSettingsLocation(haAddonRoute('a0d7b954_vscode', true))).toEqual({ kind: 'addon', slug: 'a0d7b954_vscode', open: true });
    expect(resolveSettingsPagePath(haAddonRoute('core_mosquitto', true))).toBe(haAddonRoute('core_mosquitto', true));
    for (const path of ['/settings/ha/addons/', '/settings/ha/addons/Core', '/settings/ha/addons/x/logs', '/settings/ha/addons/x/open/y', '/settings/ha/addons/..']) {
      expect(resolveHaSettingsLocation(path)).toBeNull();
    }
  });

  it("opens Home Assistant's editor for one scene or script, by a plain id only", () => {
    const scene = resolveHaSettingsLocation(haEditorRoute('scene', '1700000000001'));
    expect(scene?.kind === 'embed' ? scene.page.path : null).toBe('/config/scene/edit/1700000000001');
    const script = resolveHaSettingsLocation(haEditorRoute('script', null));
    expect(script?.kind === 'embed' ? script.page.path : null).toBe('/config/script/edit/new');
    expect(resolveSettingsPagePath(haEditorRoute('script', 'morning'))).toBe(haEditorRoute('script', 'morning'));
    for (const path of ['/settings/ha/edit/automation/x', '/settings/ha/edit/scene/../x', '/settings/ha/edit/scene/a/b', '/settings/ha/edit/script/a%2F']) {
      expect(resolveHaSettingsLocation(path)).toBeNull();
    }
  });
});
