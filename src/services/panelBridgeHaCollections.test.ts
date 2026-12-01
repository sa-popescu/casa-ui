import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HA_COLLECTION_MESSAGE_TYPES, HA_COLLECTION_WRITE_TYPES } from './haCollectionsProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeHaAdmin.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();
const USER = 'a'.repeat(32);

const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the switches', { type: 'input_boolean/list' }, true],
  ['the switches of one area', { type: 'input_boolean/list', area: 'x' }, false],
  ['a switch created', { type: 'input_boolean/create', name: 'Guests', icon: 'mdi:account', initial: false }, true],
  ['a switch with no name', { type: 'input_boolean/create', name: '  ' }, false],
  ['a switch with a strange field', { type: 'input_boolean/create', name: 'Guests', options: ['a'] }, false],
  ['a switch renamed', { type: 'input_boolean/update', input_boolean_id: 'guests', name: 'Visitors' }, true],
  ['a switch updated with nothing', { type: 'input_boolean/update', input_boolean_id: 'guests' }, false],
  ['a switch deleted', { type: 'input_boolean/delete', input_boolean_id: 'guests' }, true],
  ['a switch deleted by path', { type: 'input_boolean/delete', input_boolean_id: '../x' }, false],
  ['a number', { type: 'input_number/create', name: 'Target', min: 16, max: 28, step: 0.5, mode: 'slider', unit_of_measurement: '°C' }, true],
  ['a number with no range', { type: 'input_number/create', name: 'Target' }, false],
  ['a number with a strange mode', { type: 'input_number/create', name: 'Target', min: 0, max: 1, mode: 'dial' }, false],
  ['a list', { type: 'input_select/create', name: 'Mode', options: ['Home', 'Away'] }, true],
  ['a list with a repeated option', { type: 'input_select/create', name: 'Mode', options: ['Home', 'Home'] }, false],
  ['a list with no options', { type: 'input_select/create', name: 'Mode', options: [] }, false],
  ['a text', { type: 'input_text/create', name: 'Note', max: 100, mode: 'password' }, true],
  ['a date and time', { type: 'input_datetime/create', name: 'Alarm', has_date: false, has_time: true }, true],
  ['a counter', { type: 'counter/create', name: 'Cups', initial: 0, minimum: null, step: 1, restore: true }, true],
  ['a counter with a half step', { type: 'counter/create', name: 'Cups', step: 0.5 }, false],
  ['a timer', { type: 'timer/create', name: 'Laundry', duration: '01:30:00' }, true],
  ['a timer of a strange length', { type: 'timer/create', name: 'Laundry', duration: '90 minutes' }, false],
  ['a button', { type: 'input_button/create', name: 'Ring' }, true],
  ['a zone', { type: 'zone/create', name: 'Work', latitude: 44.43, longitude: 26.1, radius: 150, passive: false }, true],
  ['a zone off the map', { type: 'zone/create', name: 'Work', latitude: 100, longitude: 26.1 }, false],
  ['a zone moved', { type: 'zone/update', zone_id: 'work', latitude: 44.44 }, true],
  ['a person', { type: 'person/create', name: 'Ana', user_id: USER, device_trackers: ['device_tracker.ana_phone'] }, true],
  ['a person following a light', { type: 'person/create', name: 'Ana', device_trackers: ['light.kitchen'] }, false],
  ['a person with a picture', { type: 'person/update', person_id: 'ana', picture: `/api/image/serve/${'b'.repeat(32)}/512x512` }, true],
  ['a person with a picture elsewhere', { type: 'person/update', person_id: 'ana', picture: 'https://example.com/x.png' }, false],
  ['a person unlinked', { type: 'person/update', person_id: 'ana', user_id: null }, true],
  ['the general settings', { type: 'get_config' }, true],
  ['the general settings changed', { type: 'config/core/update', location_name: 'Acasă', unit_system: 'metric', time_zone: 'Europe/Bucharest', currency: 'RON', country: 'RO' }, true],
  ['the general settings changed with nothing', { type: 'config/core/update' }, false],
  ['the general settings with an internal address', { type: 'config/core/update', internal_url: 'http://x' }, false],
  ['a strange time zone', { type: 'config/core/update', time_zone: '../etc' }, false],
  ['a script listed this way', { type: 'script/list' }, false],
];

describe('panel bridge: helpers, zones, people and general settings', () => {
  it('allows the same commands on both sides, and the writes only to administrators in the app', () => {
    for (const type of HA_COLLECTION_MESSAGE_TYPES) expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
    for (const type of HA_COLLECTION_WRITE_TYPES) expect(isDashboardAdministrativeApiMessage({ type })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'zone/list' })).toBe(false);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});
