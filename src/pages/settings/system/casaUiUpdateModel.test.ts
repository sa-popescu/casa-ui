import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  compareVersions,
  findCasaUiUpdateEntity,
  normalizeVersion,
  readPanelVersion,
  resolveCasaUiUpdate,
} from './casaUiUpdateModel';
import { collectUpdateEntities } from './updateEntitiesModel';

const RELEASE = 'https://github.com/sa-popescu/casa-ui/releases/v1.13.0';

function hacsEntity(state: string, installed: string, latest: string, extra: Record<string, unknown> = {}) {
  const states: HaEntityStateMap = {
    'update.home_assistant_core_update': { state: 'off', rawAttributes: { installed_version: '2026.11.0' } },
    'update.casa_ui_update': {
      state,
      rawAttributes: { title: 'Casa UI', installed_version: installed, latest_version: latest, release_url: RELEASE, ...extra },
    },
  };
  return findCasaUiUpdateEntity(collectUpdateEntities(states));
}

describe('versions', () => {
  it('drops a leading v and orders releases', () => {
    expect(normalizeVersion('v1.12.0')).toBe('1.12.0');
    expect(normalizeVersion(' 1.12.0 ')).toBe('1.12.0');
    expect(normalizeVersion(null)).toBe('');
    expect(compareVersions('1.12.0', '1.11.1')).toBeGreaterThan(0);
    expect(compareVersions('v1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('1.12.0', 'v1.12.0')).toBe(0);
    expect(compareVersions('1.12.0-beta.2', '1.12.0')).toBeLessThan(0);
    expect(compareVersions('1.12.0-beta.10', '1.12.0-beta.2')).toBeGreaterThan(0);
  });
});

describe('findCasaUiUpdateEntity', () => {
  it('finds the HACS entity by its release link, whatever it is called', () => {
    const states: HaEntityStateMap = {
      'update.other': { state: 'on', rawAttributes: { title: 'Other', release_url: 'https://github.com/x/y/releases/v1' } },
      'update.renamed': { state: 'on', rawAttributes: { title: 'Dashboard', release_url: RELEASE } },
    };
    expect(findCasaUiUpdateEntity(collectUpdateEntities(states))?.entityId).toBe('update.renamed');
  });

  it('falls back to the title, and finds nothing without HACS', () => {
    const states: HaEntityStateMap = { 'update.x': { state: 'off', rawAttributes: { title: 'Casa UI' } } };
    expect(findCasaUiUpdateEntity(collectUpdateEntities(states))?.entityId).toBe('update.x');
    expect(findCasaUiUpdateEntity([])).toBeNull();
  });

  it('finds the Marketplace entity by its name when it carries no release link or title', () => {
    const states: HaEntityStateMap = {
      'update.card_mod': { state: 'off', rawAttributes: { friendly_name: 'card-mod' } },
      'update.casaui_2': { state: 'on', rawAttributes: { friendly_name: 'Casa UI update' } },
    };
    expect(findCasaUiUpdateEntity(collectUpdateEntities(states))?.entityId).toBe('update.casaui_2');
  });
});

describe('resolveCasaUiUpdate', () => {
  it('offers a release HACS has found', () => {
    expect(resolveCasaUiUpdate(hacsEntity('on', 'v1.12.0', 'v1.13.0'), '1.12.0', '1.12.0')).toMatchObject({
      phase: 'available',
      version: '1.13.0',
      entityId: 'update.casa_ui_update',
      releaseUrl: RELEASE,
    });
  });

  it('shows the install while HACS runs it', () => {
    const entry = hacsEntity('on', 'v1.12.0', 'v1.13.0', { in_progress: true, update_percentage: 40 });
    expect(resolveCasaUiUpdate(entry, '1.12.0', '1.12.0')).toMatchObject({ phase: 'installing', percentage: 40 });
  });

  it('asks for a restart while the integration still runs the earlier release', () => {
    const entry = hacsEntity('off', 'v1.13.0', 'v1.13.0');
    expect(resolveCasaUiUpdate(entry, '1.12.0', '1.12.0')).toMatchObject({ phase: 'restart', version: '1.13.0' });
    // Without the panel's version the safe step is the restart.
    expect(resolveCasaUiUpdate(entry, '1.12.0', null).phase).toBe('restart');
  });

  it('asks for a reload once Home Assistant runs the new release and this page does not', () => {
    const entry = hacsEntity('off', 'v1.13.0', 'v1.13.0');
    expect(resolveCasaUiUpdate(entry, '1.12.0', '1.13.0')).toMatchObject({ phase: 'reload', version: '1.13.0' });
  });

  it('has nothing to do when the page runs the installed release or a newer one', () => {
    expect(resolveCasaUiUpdate(hacsEntity('off', 'v1.13.0', 'v1.13.0'), '1.13.0', '1.13.0').phase).toBe('none');
    // A build deployed from source can be ahead of what HACS installed.
    expect(resolveCasaUiUpdate(hacsEntity('off', 'v1.12.0', 'v1.12.0'), '1.13.0', '1.13.0').phase).toBe('none');
    expect(resolveCasaUiUpdate(null, '1.13.0', '1.13.0').phase).toBe('none');
  });

  it('keeps only an https release link', () => {
    const entry = hacsEntity('on', 'v1.12.0', 'v1.13.0', { release_url: 'javascript:alert(1)//github.com/sa-popescu/casa-ui/' });
    expect(resolveCasaUiUpdate(entry, '1.12.0', '1.12.0').releaseUrl).toBeNull();
  });
});

describe('readPanelVersion', () => {
  it('reads the version the integration registered its panel with', () => {
    expect(readPanelVersion({ casaui: { config: { version: '1.13.0', app_url: '/x' } } })).toBe('1.13.0');
    expect(readPanelVersion({ lovelace: {} })).toBeNull();
    expect(readPanelVersion(null)).toBeNull();
  });
});
