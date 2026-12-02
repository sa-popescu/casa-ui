import { describe, expect, it } from 'vitest';
import type { HaIntegrationEntry } from '../../../services/haAdminProtocol';
import {
  addIntegrationRoute,
  deviceSearchEntries,
  entitySearchEntries,
  foldSearchText,
  integrationRoute,
  integrationSearchEntries,
  routeQueryParam,
  searchSettings,
  type SettingsSearchEntry,
} from './settingsSearchModel';

const page = (id: string, title: string, context: string, keywords = ''): SettingsSearchEntry => ({
  id,
  group: 'settings',
  title,
  context,
  keywords,
  target: { kind: 'route', path: `/settings/${id}` },
});

const integration = (entryId: string, name: string, title: string, state = 'loaded'): HaIntegrationEntry => ({
  entryId,
  domain: name.toLowerCase().replace(/\s+/g, '_'),
  name,
  title,
  state,
  reason: null,
  disabledBy: null,
  devices: 1,
  entities: 2,
  supportsReload: true,
  isCasaUi: false,
});

const settingsPages = [
  page('network', 'Rețea', 'Avansat', 'wifi adrese url'),
  page('integrations', 'Integrări', 'Integrări și dispozitive', 'servicii conectate'),
  page('appearance', 'Aspect', 'Aspect și acest dispozitiv', 'temă întunecată luminoasă'),
  page('backups', 'Copii de siguranță', 'Sistem și întreținere', 'backup restaurare'),
];

describe('searchSettings', () => {
  it('finds a page without the diacritics and in any case', () => {
    expect(foldSearchText('Rețea Întunecată')).toBe('retea intunecata');
    const [settings] = searchSettings(settingsPages, 'retea');
    expect(settings?.entries.map((entry) => entry.id)).toEqual(['network']);
  });

  it('finds a page by what it is for, not only by its name', () => {
    expect(searchSettings(settingsPages, 'tema intunecata')[0]?.entries[0]?.id).toBe('appearance');
    expect(searchSettings(settingsPages, 'backup')[0]?.entries[0]?.id).toBe('backups');
    expect(searchSettings(settingsPages, 'wifi')[0]?.entries[0]?.id).toBe('network');
  });

  it('finds an integration by its name and opens it unfolded', () => {
    const entries = [
      ...settingsPages,
      ...integrationSearchEntries(
        [integration('tapo-1', 'TP-Link Tapo', 'Priza birou'), integration('tuya-1', 'Tuya', 'Tuya', 'setup_retry')],
        'Integrare',
        undefined,
        { failed: 'Nu funcționează', disabled: 'Oprită' },
      ),
    ];
    const results = searchSettings([...entries, page('integrations-kw', 'Integrări', 'Casa', 'tapo tuya')], 'Tapo');
    // The integration itself before the page that only mentions the word.
    expect(results.map((result) => result.group)).toEqual(['integrations', 'settings']);
    const tapo = results[0]!.entries[0]!;
    expect(tapo.title).toBe('Priza birou');
    expect(tapo.context).toBe('TP-Link Tapo · Integrare');
    expect(tapo.target).toEqual({ kind: 'route', path: integrationRoute('tapo-1') });
    expect(tapo.value).toBeNull();

    const tuya = searchSettings(entries, 'tuya')[0]!.entries[0]!;
    expect(tuya.value).toBe('Nu funcționează');
    expect(tuya.tone).toBe('warn');
  });

  it('ranks a title that starts with the words above one that only mentions them', () => {
    const entries = [page('a', 'Senzori de ușă', 'Casa', 'integrari'), page('b', 'Integrări', 'Integrări și dispozitive')];
    expect(searchSettings(entries, 'integr')[0]?.entries.map((entry) => entry.id)).toEqual(['b', 'a']);
  });

  it('needs every word typed, and finds nothing for nothing', () => {
    expect(searchSettings(settingsPages, 'retea backup')).toEqual([]);
    expect(searchSettings(settingsPages, '   ')).toEqual([]);
  });

  it('keeps each group short and says how many it left out', () => {
    const many = Array.from({ length: 12 }, (_, index) => page(`p${index}`, `Pagina ${index}`, 'Casa'));
    const [settings] = searchSettings(many, 'pagina', 8);
    expect(settings?.entries).toHaveLength(8);
    expect(settings?.total).toBe(12);
  });
});

describe('the things inside Settings', () => {
  it('lists the devices with their room, not the integrations’ own rows', () => {
    const entries = deviceSearchEntries(
      [
        { id: 'd1', name: 'Plug', nameByUser: 'Priza birou', areaId: 'office', manufacturer: 'TP-Link' },
        { id: 'svc', name: 'Sun', entryType: 'service' },
      ],
      [{ area_id: 'office', name: 'Birou' }],
      'Dispozitiv',
    );
    expect(entries).toHaveLength(1);
    // Found by the maker's name too, after it was renamed.
    expect(searchSettings(entries, 'plug')[0]?.entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ title: 'Priza birou', context: 'Birou · TP-Link', target: { kind: 'route', path: '/settings/devices/d1' } });
  });

  it('opens a scene, a script, an automation or a helper on the page that keeps it', () => {
    const entries = entitySearchEntries(
      {
        'scene.seara': { state: 'on', rawAttributes: { friendly_name: 'Seară liniștită' } },
        'script.cafea': { state: 'off', rawAttributes: {} },
        'automation.lumina_hol': { state: 'on', rawAttributes: { friendly_name: 'Lumina hol' } },
        'input_boolean.oaspeti': { state: 'off', rawAttributes: { friendly_name: 'Oaspeți' } },
        'light.hol': { state: 'on', rawAttributes: { friendly_name: 'Hol' } },
      },
      { scenes: 'Scene', scripts: 'Scripturi', automations: 'Automatizări', helpers: 'Ajutoare' },
    );
    expect(entries.map((entry) => [entry.title, entry.group, entry.target])).toEqual([
      ['Seară liniștită', 'automations', { kind: 'route', path: '/settings/ha/scenes' }],
      ['cafea', 'automations', { kind: 'route', path: '/settings/ha/scripts' }],
      ['Lumina hol', 'automations', { kind: 'route', path: '/automations' }],
      ['Oaspeți', 'helpers', { kind: 'route', path: '/settings/ha/helpers' }],
    ]);
  });

  it('carries what the search asked for in the address', () => {
    expect(routeQueryParam(integrationRoute('a b'), 'entry')).toBe('a b');
    expect(routeQueryParam(addIntegrationRoute(' tapo '), 'q')).toBe('tapo');
    expect(routeQueryParam('/settings/ha/integrations', 'entry')).toBeNull();
  });
});
