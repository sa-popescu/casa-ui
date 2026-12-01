import { describe, expect, it } from 'vitest';
import { parseHaConfigCheck, parseHaEnergy, parseHaNetwork, parseHaVoice } from '../../../services/haSystemProtocol';
import type { HaEntityStateMap } from '../../../types/ha';
import { normalizeHaUrl } from './HaNetworkPage';
import { matchStates, parseActionData } from './haDevTools';
import { resolveHaSettingsLocation } from './haSettingsRoutes';

describe('the energy answer', () => {
  it('keeps sources, followed devices and candidates, skipping broken rows', () => {
    const energy = parseHaEnergy({
      available: true,
      sources: [{ type: 'grid', name: null, stats: [{ role: 'from', statistic_id: 'sensor.grid_in', name: 'Grid in' }, { role: 'to' }] }, 'junk'],
      devices: [{ statistic_id: 'sensor.kettle', name: 'Kettle' }, { name: 'nameless' }],
      candidates: [{ statistic_id: 'sensor.oven' }],
    });
    expect(energy).toEqual({
      available: true,
      sources: [{ type: 'grid', name: null, stats: [{ role: 'from', statisticId: 'sensor.grid_in', name: 'Grid in' }] }],
      devices: [{ statisticId: 'sensor.kettle', name: 'Kettle' }],
      candidates: [{ statisticId: 'sensor.oven', name: 'sensor.oven' }],
    });
    expect(parseHaEnergy('nope')).toBeNull();
  });
});

describe('the network answer', () => {
  it('reads the addresses and the adapters', () => {
    const network = parseHaNetwork({
      available: true,
      internal_url: 'http://10.0.0.2:8123',
      external_url: '',
      adapters: [{ name: 'eth0', enabled: true, default: true, ipv4: ['10.0.0.2/24'], ipv6: [] }],
      configured_adapters: ['eth0'],
    });
    expect(network?.internalUrl).toBe('http://10.0.0.2:8123');
    expect(network?.adapters[0]).toMatchObject({ name: 'eth0', enabled: true, isDefault: true, ipv4: ['10.0.0.2/24'] });
    expect(network?.configured).toEqual(['eth0']);
  });

  it('accepts only an address Home Assistant can keep', () => {
    expect(normalizeHaUrl('  https://casa.example.org/ ')).toBe('https://casa.example.org');
    expect(normalizeHaUrl('http://192.168.1.10:8123')).toBe('http://192.168.1.10:8123');
    expect(normalizeHaUrl('')).toBe('');
    expect(normalizeHaUrl('casa.example.org')).toBeNull();
    expect(normalizeHaUrl('https://casa.example.org/path')).toBeNull();
    expect(normalizeHaUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('the voice answer', () => {
  it('reads assistants, the default one and what is exposed', () => {
    const voice = parseHaVoice({
      available: true,
      preferred: 'p1',
      pipelines: [{ id: 'p1', name: 'Home', language: 'ro', conversation_engine: 'conversation.home_assistant', stt_engine: null }, { name: 'no id' }],
      entities: [{ entity_id: 'light.kitchen', name: 'Kitchen', exposed: true }, { entity_id: 'not an id' }],
    });
    expect(voice?.pipelines).toEqual([{ id: 'p1', name: 'Home', language: 'ro', conversationEngine: 'conversation.home_assistant', sttEngine: null, ttsEngine: null, wakeWord: null }]);
    expect(voice?.preferred).toBe('p1');
    expect(voice?.entities).toEqual([{ entityId: 'light.kitchen', name: 'Kitchen', exposed: true }]);
  });

  it('reads a configuration check', () => {
    expect(parseHaConfigCheck({ valid: false, errors: ['bad'], warnings: [] })).toEqual({ valid: false, errors: ['bad'], warnings: [] });
  });
});

describe('the developer tools', () => {
  it('reads action data as JSON or as key: value lines', () => {
    expect(parseActionData('')).toEqual({ data: {} });
    expect(parseActionData('{"brightness": 120}')).toEqual({ data: { brightness: 120 } });
    expect(parseActionData('entity_id: light.kitchen\n# a note\nbrightness: 120\non: true\nrgb_color: [255, 0, 0]\nname: "Lamp"')).toEqual({
      data: { entity_id: 'light.kitchen', brightness: 120, on: true, rgb_color: [255, 0, 0], name: 'Lamp' },
    });
    expect(parseActionData('[1, 2]')).toEqual({ error: 1 });
    expect(parseActionData('{broken')).toEqual({ error: 1 });
    expect(parseActionData('entity_id: light.kitchen\nnot a pair')).toEqual({ error: 2 });
  });

  it('finds states by every word, in order of id', () => {
    const states = {
      'light.kitchen': { state: 'on', rawAttributes: { friendly_name: 'Kitchen lamp' } },
      'light.bedroom': { state: 'off', rawAttributes: { friendly_name: 'Bedroom' } },
      'sensor.kitchen_temp': { state: '21.5', rawAttributes: {} },
    } as unknown as HaEntityStateMap;
    expect(matchStates(states, '', 10).rows.map((row) => row.entityId)).toEqual(['light.bedroom', 'light.kitchen', 'sensor.kitchen_temp']);
    expect(matchStates(states, 'kitchen', 10).rows.map((row) => row.entityId)).toEqual(['light.kitchen', 'sensor.kitchen_temp']);
    expect(matchStates(states, 'lamp on', 10).rows.map((row) => row.entityId)).toEqual(['light.kitchen']);
    expect(matchStates(states, '', 1)).toMatchObject({ total: 3, rows: [{ entityId: 'light.bedroom' }] });
  });
});

describe('the system pages', () => {
  it('have their own addresses, and Home Assistant’s own pages stay reachable', () => {
    for (const page of ['energy', 'network', 'voice', 'developer-tools'] as const) {
      expect(resolveHaSettingsLocation(`/settings/ha/${page}`)).toEqual({ kind: 'page', page });
      expect(resolveHaSettingsLocation(`/settings/ha/open/${page}`)?.kind).toBe('embed');
    }
  });
});
