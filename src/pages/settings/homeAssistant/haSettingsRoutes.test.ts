import { describe, expect, it } from 'vitest';
import { resolveSettingsPagePath } from '../settingsRoutes';
import { HA_EMBEDDED_PAGES, haEmbeddedPageRoute, haSettingsPageRoute, resolveHaSettingsLocation } from './haSettingsRoutes';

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
});
