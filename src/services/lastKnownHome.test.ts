// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { must } from '../test/must';
import type { HaEntityStateMap } from '../types/ha';
import {
  buildLastKnownHome,
  clearLastKnownHome,
  LAST_KNOWN_HOME_MAX_AGE_MS,
  LAST_KNOWN_HOME_STORAGE_KEY,
  loadLastKnownHome,
  parseLastKnownHome,
  projectEntityForCache,
  saveLastKnownHome,
  serializeLastKnownHome,
} from './lastKnownHome';

const NOW = Date.UTC(2026, 8, 30, 9, 0, 0);

const states: HaEntityStateMap = {
  'light.kitchen': {
    state: 'on',
    brightness: 60,
    rawAttributes: { friendly_name: 'Kitchen', brightness: 153, supported_features: 32 },
  },
  'camera.door': {
    state: 'idle',
    imageUrl: '/api/camera_proxy/camera.door?token=secret-token',
    rawAttributes: {
      friendly_name: 'Door',
      access_token: 'secret-token',
      entity_picture: '/api/camera_proxy/camera.door?token=secret-token',
    },
  },
  'person.ana': {
    state: 'home',
    rawAttributes: { friendly_name: 'Ana', latitude: 44.43, longitude: 26.1, gps_accuracy: 12, user_id: 'abc' },
  },
  'media_player.tv': {
    state: 'playing',
    mediaImageUrl: 'https://example.invalid/art.jpg?authSig=secret',
    rawAttributes: { friendly_name: 'TV', media_title: 'News', entity_picture: '/api/media_player_proxy/tv?token=x' },
  },
  'climate.living': {
    state: 'heat',
    rawAttributes: { friendly_name: 'Living', current_temperature: 21.5, temperature: 22, hvac_action: 'heating' },
  },
  'sensor.power': { state: '120', rawAttributes: { friendly_name: 'Power', unit_of_measurement: 'W' } },
};

const areas = [
  { area_id: 'living', name: 'Living room', temperature_entity_id: 'sensor.living_t', picture: '/api/image/serve/x' },
];

afterEach(() => {
  window.localStorage.clear();
});

describe('what the snapshot keeps', () => {
  it('keeps states, names and readings, never pictures, tokens or locations', () => {
    const snapshot = buildLastKnownHome({
      states,
      entityIds: ['light.kitchen', 'camera.door', 'person.ana', 'media_player.tv', 'climate.living', 'missing.one'],
      areas,
      savedAt: NOW,
    });
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('token');
    expect(text).not.toContain('latitude');
    expect(text).not.toContain('user_id');
    expect(text).not.toContain('/api/');
    expect(snapshot.states['light.kitchen']).toEqual({
      state: 'on',
      brightness: 60,
      rawAttributes: { friendly_name: 'Kitchen', brightness: 153, supported_features: 32 },
    });
    expect(snapshot.states['person.ana']).toEqual({ state: 'home', rawAttributes: { friendly_name: 'Ana' } });
    expect(must(snapshot.states['climate.living'], 'climate.living').rawAttributes).toMatchObject({ current_temperature: 21.5, temperature: 22 });
    // Only the entities asked for: not the power sensor, nothing for a missing id.
    expect(Object.keys(snapshot.states).sort()).toEqual(
      ['camera.door', 'climate.living', 'light.kitchen', 'media_player.tv', 'person.ana'].sort(),
    );
    expect(snapshot.areas).toEqual([{ area_id: 'living', name: 'Living room', temperature_entity_id: 'sensor.living_t' }]);
  });

  it('keeps only the state and the name in the minimal form', () => {
    expect(projectEntityForCache(must(states['climate.living'], 'climate.living'), true)).toEqual({
      state: 'heat',
      rawAttributes: { friendly_name: 'Living' },
    });
  });
});

describe('the size cap', () => {
  const many: HaEntityStateMap = Object.fromEntries(
    Array.from({ length: 200 }, (_, index) => [
      `sensor.reading_${index}`,
      { state: String(index), rawAttributes: { friendly_name: `Reading ${index}`, unit_of_measurement: 'kWh', device_class: 'energy' } },
    ]),
  );
  const snapshot = buildLastKnownHome({ states: many, entityIds: Object.keys(many), areas: [], savedAt: NOW });
  const fullLength = JSON.stringify(snapshot).length;

  it('stores the full snapshot when it fits', () => {
    expect(serializeLastKnownHome(snapshot, fullLength)).toBe(JSON.stringify(snapshot));
  });

  it('falls back to names and states, then to nothing', () => {
    const minimal = serializeLastKnownHome(snapshot, fullLength - 1);
    expect(minimal).not.toBeNull();
    expect(minimal!.length).toBeLessThan(fullLength);
    expect(minimal).not.toContain('kWh');
    expect(serializeLastKnownHome(snapshot, 100)).toBeNull();
  });

  it('removes an older snapshot rather than keep one that no longer fits', () => {
    expect(saveLastKnownHome(snapshot)).toBe(true);
    expect(saveLastKnownHome(snapshot, window.localStorage, 100)).toBe(false);
    expect(window.localStorage.getItem(LAST_KNOWN_HOME_STORAGE_KEY)).toBeNull();
  });
});

describe('loading', () => {
  it('reads back what was saved', () => {
    const snapshot = buildLastKnownHome({ states, entityIds: ['light.kitchen'], areas, savedAt: NOW });
    expect(saveLastKnownHome(snapshot)).toBe(true);
    expect(loadLastKnownHome(window.localStorage, NOW + 60_000)).toEqual(snapshot);
  });

  it('forgets a snapshot older than a week, an empty one and a foreign value', () => {
    const snapshot = buildLastKnownHome({ states, entityIds: ['light.kitchen'], areas, savedAt: NOW });
    saveLastKnownHome(snapshot);
    expect(loadLastKnownHome(window.localStorage, NOW + LAST_KNOWN_HOME_MAX_AGE_MS + 1)).toBeNull();

    saveLastKnownHome(buildLastKnownHome({ states, entityIds: [], areas, savedAt: NOW }));
    expect(loadLastKnownHome(window.localStorage, NOW)).toBeNull();

    window.localStorage.setItem(LAST_KNOWN_HOME_STORAGE_KEY, '{"version":2,"savedAt":1,"states":{}}');
    expect(loadLastKnownHome(window.localStorage, NOW)).toBeNull();
    window.localStorage.setItem(LAST_KNOWN_HOME_STORAGE_KEY, 'not json');
    expect(loadLastKnownHome(window.localStorage, NOW)).toBeNull();
  });

  it('projects a stored value again, so a hand-edited one cannot bring secrets in', () => {
    const parsed = parseLastKnownHome({
      version: 1,
      savedAt: NOW,
      states: {
        'camera.door': { state: 'idle', imageUrl: '/x?token=1', rawAttributes: { access_token: 'x', friendly_name: 'Door' } },
        'bad.entity': { nope: true },
      },
      areas: [{ area_id: 'a', name: 'A', picture: '/p' }, { name: 'no id' }],
    });
    expect(parsed?.states).toEqual({ 'camera.door': { state: 'idle', rawAttributes: { friendly_name: 'Door' } } });
    expect(parsed?.areas).toEqual([{ area_id: 'a', name: 'A' }]);
  });

  it('clears on request', () => {
    saveLastKnownHome(buildLastKnownHome({ states, entityIds: ['light.kitchen'], areas, savedAt: NOW }));
    clearLastKnownHome();
    expect(loadLastKnownHome(window.localStorage, NOW)).toBeNull();
  });
});
