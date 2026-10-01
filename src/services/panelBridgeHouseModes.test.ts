import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { at, must } from '../test/must';
import { SAMPLE_HOUSE_MODES_FINGERPRINT, sampleHouseModes } from './houseModes.fixture';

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
const modes = sampleHouseModes();
const set = (value: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'casaui/modes/set',
  modes: value,
  expected_fingerprint: SAMPLE_HOUSE_MODES_FINGERPRINT,
  ...extra,
});
const withMode = (index: number, patch: Record<string, unknown>) =>
  modes.map((mode, position) => (position === index ? { ...mode, ...patch } : mode));
const withAction = (action: unknown) => withMode(0, { actions: [action] });
const withTriggers = (patch: Record<string, unknown>) => withMode(3, { triggers: { ...at(modes, 3).triggers, ...patch } });
const { icon: _icon, ...modeWithoutIcon } = at(modes, 0);

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['get', { type: 'casaui/modes/get' }, true],
  ['get with a filter', { type: 'casaui/modes/get', mode_id: 'home' }, false],
  ['activate', { type: 'casaui/modes/activate', mode_id: 'away' }, true],
  ['activate without an id', { type: 'casaui/modes/activate' }, false],
  ['activate by name', { type: 'casaui/modes/activate', mode_id: 'Plecat' }, false],
  ['activate with a user', { type: 'casaui/modes/activate', mode_id: 'away', user_id: 'someone' }, false],
  ['activate with a lock code', { type: 'casaui/modes/activate', mode_id: 'away', code: '1234' }, false],
  ['set the sample modes', set(modes), true],
  ['set one mode without actions', set([{ ...at(modes, 0), actions: [], triggers: { ...at(modes, 0).triggers, from_modes: [] } }]), true],
  ['set with a null fingerprint', set(modes, { expected_fingerprint: null }), false],
  ['set with a short fingerprint', set(modes, { expected_fingerprint: 'abc' }), false],
  ['set without a fingerprint', { type: 'casaui/modes/set', modes }, false],
  ['set with an extra field', set(modes, { force: true }), false],
  ['set no modes', set([]), false],
  ['set thirteen modes', set(Array.from({ length: 13 }, (_, index) => ({ ...modes[3], id: `m${index}`, name: `M${index}` }))), false],
  ['set modes that are not a list', set({ modes }), false],
  ['a mode with an extra field', set(withMode(0, { color: 'red' })), false],
  ['a mode without an icon', set([modeWithoutIcon, ...modes.slice(1)]), false],
  ['a mode id with capitals', set(withMode(3, { id: 'Vacation' })), false],
  ['a repeated id', set(withMode(3, { id: 'home' })), false],
  ['a name repeated in another case', set(withMode(3, { name: 'ACASĂ' })), false],
  ['a name with an edge space', set(withMode(3, { name: 'Vacanță ' })), false],
  ['a name over 40 characters', set(withMode(3, { name: 'x'.repeat(41) })), false],
  ['a name with a line break', set(withMode(3, { name: 'Va\ncanță' })), false],
  ['an unknown icon', set(withMode(3, { icon: 'rocket' })), false],
  ['31 actions', set(withMode(3, { actions: Array(31).fill(at(modes, 1).actions[0]) })), false],
  ['lights on at 40 %', set(withAction({ kind: 'lights', power: 'on', scope: 'entities', targets: ['light.hol'], brightness: 40 })), true],
  ['a brightness when turning off', set(withAction({ kind: 'lights', power: 'off', scope: 'all', targets: [], brightness: 40 })), false],
  ['brightness 0', set(withAction({ kind: 'lights', power: 'on', scope: 'all', targets: [], brightness: 0 })), false],
  ['brightness 50.5', set(withAction({ kind: 'lights', power: 'on', scope: 'all', targets: [], brightness: 50.5 })), false],
  ['targets with scope all', set(withAction({ kind: 'lights', power: 'off', scope: 'all', targets: ['light.hol'], brightness: null })), false],
  ['no targets with scope entities', set(withAction({ kind: 'lights', power: 'off', scope: 'entities', targets: [], brightness: null })), false],
  ['a switch in a lights action', set(withAction({ kind: 'lights', power: 'off', scope: 'entities', targets: ['switch.hol'], brightness: null })), false],
  ['a repeated target', set(withAction({ kind: 'lights', power: 'off', scope: 'entities', targets: ['light.a', 'light.a'], brightness: null })), false],
  ['an area id with a space', set(withAction({ kind: 'lights', power: 'off', scope: 'areas', targets: ['hol intrare'], brightness: null })), false],
  ['51 targets', set(withAction({ kind: 'lights', power: 'off', scope: 'entities', targets: Array.from({ length: 51 }, (_, i) => `light.l${i}`), brightness: null })), false],
  ['a lights action without brightness', set(withAction({ kind: 'lights', power: 'off', scope: 'all', targets: [] })), false],
  ['climate to 21.5 heat', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: 'heat', temperature: 21.5 })), true],
  ['climate that sets nothing', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: null, temperature: null })), false],
  ['a temperature with climate off', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: 'off', temperature: 20 })), false],
  ['two decimals', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: null, temperature: 21.25 })), false],
  ['150 degrees', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: null, temperature: 150 })), false],
  ['an unknown hvac mode', set(withAction({ kind: 'climate', scope: 'all', targets: [], hvac_mode: 'boost', temperature: null })), false],
  ['covers open', set(withAction({ kind: 'covers', position: 'open', scope: 'all', targets: [] })), true],
  ['covers halfway', set(withAction({ kind: 'covers', position: 50, scope: 'all', targets: [] })), false],
  ['media off', set(withAction({ kind: 'media', command: 'turn_off', scope: 'all', targets: [] })), true],
  ['media play', set(withAction({ kind: 'media', command: 'play', scope: 'all', targets: [] })), false],
  ['a lock with a code', set(withAction({ kind: 'locks', command: 'lock', scope: 'all', targets: [], code: '1234' })), false],
  ['locking a chosen lock', set(withAction({ kind: 'locks', command: 'lock', scope: 'entities', targets: ['lock.usa'] })), true],
  ['unlocking every lock', set(withAction({ kind: 'locks', command: 'unlock', scope: 'all', targets: [] })), false],
  ['unlocking a chosen lock', set(withAction({ kind: 'locks', command: 'unlock', scope: 'entities', targets: ['lock.usa'] })), false],
  ['a scene', set(withAction({ kind: 'run', entity: 'scene.seara' })), true],
  ['running a light', set(withAction({ kind: 'run', entity: 'light.hol' })), false],
  ['an unknown kind', set(withAction({ kind: 'alarm', command: 'arm', scope: 'all', targets: [] })), false],
  ['a time trigger', set(withTriggers({ time: '07:15' })), true],
  ['time 24:00', set(withTriggers({ time: '24:00' })), false],
  ['time without a leading zero', set(withTriggers({ time: '7:15' })), false],
  ['sunrise plus an hour', set(withTriggers({ sun: { event: 'sunrise', offset: 60 } })), true],
  ['an offset over three hours', set(withTriggers({ sun: { event: 'sunset', offset: 181 } })), false],
  ['an unknown sun event', set(withTriggers({ sun: { event: 'noon', offset: 0 } })), false],
  ['away after an hour', set(withTriggers({ away: { minutes: 60 } })), true],
  ['away after half a minute', set(withTriggers({ away: { minutes: 0.5 } })), false],
  ['away over 12 hours', set(withTriggers({ away: { minutes: 721 } })), false],
  ['arrive as a number', set(withTriggers({ arrive: 1 })), false],
  ['from its own mode', set(withTriggers({ from_modes: ['vacation'] })), false],
  ['from an unknown mode', set(withTriggers({ from_modes: ['ghost'] })), false],
  ['a trigger extra field', set(withTriggers({ people: 2 })), false],
  [
    'a document over 64 KiB',
    set(Array.from({ length: 12 }, (_, index) => ({
      ...modes[3],
      id: `m${index}`,
      name: `M${index}`,
      actions: Array(30).fill({ kind: 'run', entity: `script.${'y'.repeat(180)}` }),
    }))),
    false,
  ],
];

describe('panel bridge house modes', () => {
  it('allows the three commands on both sides', () => {
    for (const type of ['casaui/modes/get', 'casaui/modes/set', 'casaui/modes/activate']) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
    }
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/modes/delete')).toBe(false);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });

  it('keeps changing the modes administrative in the app', () => {
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/modes/set' })).toBe(true);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/modes/activate' })).toBe(false);
    expect(isDashboardAdministrativeApiMessage({ type: 'casaui/modes/get' })).toBe(false);
  });
});
