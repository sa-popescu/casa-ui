import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import { SAMPLE_FINGERPRINT, sampleDocument, sampleRule } from './notificationRulesProtocol.fixture';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeClientLog.test.ts.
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
const SET = 'casaui/notifications/set';
const every = sampleDocument(
  sampleRule('left_open', { id: 'a1', quiet_hours: { start: '22:00', end: '07:00' }, repeat_minutes: 30 }),
  sampleRule('left_on', { id: 'a2', mode: 'duration', minutes: 120, recipients: ['person.andrei', 'mobile_app_lenovotablet'] }),
  sampleRule('unavailable', { id: 'a3' }),
  sampleRule('low_battery', { id: 'a4', entities: ['sensor.motion_battery'] }),
  sampleRule('safety', { id: 'a5', entities: [] }),
  sampleRule('custom', { id: 'a6', entities: ['sensor.washer_power'], state: '0', action: { verb: 'off', entity_id: 'switch.washer' }, message: '{name}: gata' }),
);
const write = (value: unknown, fingerprint: unknown = SAMPLE_FINGERPRINT) => ({ type: SET, value, expected_fingerprint: fingerprint });

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the rules', { type: 'casaui/notifications/get' }, true],
  ['the history', { type: 'casaui/notifications/history' }, true],
  ['the members’ summary', { type: 'casaui/notifications/summary' }, true],
  ['the summary of one rule', { type: 'casaui/notifications/summary', rule_id: 'r1' }, false],
  ['a test to a person', { type: 'casaui/notifications/test', recipient: 'person.andreea' }, true],
  ['a test to a device', { type: 'casaui/notifications/test', recipient: 'mobile_app_lenovotablet' }, true],
  ['a first save of every template', write(every, null), true],
  ['a save of no rules', write(sampleDocument()), true],
  ['the rules with a limit', { type: 'casaui/notifications/get', limit: 5 }, false],
  ['the history of a user', { type: 'casaui/notifications/history', user_id: 'x' }, false],
  ['a test to every device', { type: 'casaui/notifications/test', recipient: 'notify' }, false],
  ['a test to a service of another integration', { type: 'casaui/notifications/test', recipient: 'telegram_bot' }, false],
  ['a test with a message', { type: 'casaui/notifications/test', recipient: 'person.andrei', message: 'hi' }, false],
  ['a test without a recipient', { type: 'casaui/notifications/test' }, false],
  ['a save without a fingerprint', { type: SET, value: every }, false],
  ['a save with a short fingerprint', write(every, 'abc'), false],
  ['a save that clears', write(null), false],
  ['a save with an extra field', { ...write(every), force: true }, false],
  ['a document of another version', write({ ...every, version: 2 }), false],
  ['a rule with a field of another template', write(sampleDocument({ ...sampleRule('left_open'), mode: 'away' } as never)), false],
  ['a rule with free-form YAML', write(sampleDocument({ ...sampleRule('custom'), yaml: 'service: lock.unlock' } as never)), false],
  ['a button that unlocks', write(sampleDocument(sampleRule('custom', { action: { verb: 'unlock', entity_id: 'lock.front' } }))), false],
  ['a button that turns a lock off', write(sampleDocument(sampleRule('custom', { action: { verb: 'off', entity_id: 'lock.front' } }))), false],
  ['a left-open rule on a light', write(sampleDocument(sampleRule('left_open', { entities: ['light.kitchen'] }))), false],
  ['a left-open rule without entities', write(sampleDocument(sampleRule('left_open', { entities: [] }))), false],
  ['a recipient that is a notify group', write(sampleDocument(sampleRule('left_open', { recipients: ['all_phones'] }))), false],
  ['no recipient', write(sampleDocument(sampleRule('left_open', { recipients: [] }))), false],
  ['quiet hours of no length', write(sampleDocument(sampleRule('left_open', { quiet_hours: { start: '07:00', end: '07:00' } }))), false],
  ['a reminder every minute', write(sampleDocument(sampleRule('left_open', { repeat_minutes: 1 }))), false],
  ['a battery reminder', write(sampleDocument(sampleRule('low_battery', { repeat_minutes: 60 }))), false],
  ['the reserved id', write(sampleDocument(sampleRule('left_open', { id: 'test' }))), false],
  ['two rules with one id', write(sampleDocument(sampleRule('left_open'), sampleRule('safety'))), false],
  ['a name on two lines', write(sampleDocument(sampleRule('left_open', { name: 'a\nb' }))), false],
  ['51 rules', write(sampleDocument(...Array.from({ length: 51 }, (_, index) => sampleRule('safety', { id: `s${index}` })))), false],
];

describe('panel bridge notification rules', () => {
  it('allows the five commands', () => {
    for (const type of ['get', 'set', 'test', 'history', 'summary']) {
      expect(bridge.ALLOWED_WS_TYPES.has(`casaui/notifications/${type}`)).toBe(true);
    }
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/notifications/clear')).toBe(false);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});
