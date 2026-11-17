import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';
import { CONSUMABLE_FORGET_TYPE, CONSUMABLE_REPLACED_TYPE, forgetConsumable, markConsumableReplaced } from './consumablesProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeHouseModes.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage };`) as () => { isValidWsMessage: (message: unknown) => boolean };
  return factory();
}

const bridge = loadBridge();
const DEVICE = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
const replaced = (extra: Record<string, unknown> = {}) => ({ type: CONSUMABLE_REPLACED_TYPE, device_id: DEVICE, consumable_id: 'filter', ...extra });
const forget = (extra: Record<string, unknown> = {}) => ({ type: CONSUMABLE_FORGET_TYPE, device_id: DEVICE, consumable_id: 'filter', ...extra });

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['replaced now', replaced(), true],
  ['replaced at a time', replaced({ at: '2026-05-14T08:30:00.000Z' }), true],
  ['undone', replaced({ undo: true }), true],
  ['replaced at no time', replaced({ at: 'yesterday' }), false],
  ['replaced at a number', replaced({ at: 1_700_000_000_000 }), false],
  ['replaced at a long text', replaced({ at: `2026-05-14T08:30:00.000Z${' '.repeat(40)}` }), false],
  ['undo as text', replaced({ undo: 'yes' }), false],
  ['replaced for someone else', replaced({ user_id: 'someone' }), false],
  ['a consumable id with capitals', replaced({ consumable_id: 'Filter' }), false],
  ['a consumable id too long', replaced({ consumable_id: 'a'.repeat(25) }), false],
  ['a device id with a slash', replaced({ device_id: '../x' }), false],
  ['without a device', { type: CONSUMABLE_REPLACED_TYPE, consumable_id: 'filter' }, false],
  ['forget', forget(), true],
  ['forget at a time', forget({ at: '2026-05-14T08:30:00.000Z' }), false],
  ['forget everything', { type: CONSUMABLE_FORGET_TYPE, device_id: DEVICE }, false],
];

describe('the consumables commands through the panel bridge', () => {
  it.each(MESSAGES)('%s: the app and the parent page agree', (_name, message, expected) => {
    expect(validatePanelApiMessage(message)).toBe(expected);
    expect(bridge.isValidWsMessage(message)).toBe(expected);
  });

  it('forgets for administrators only; anyone who may control the house says one was replaced', () => {
    expect(isDashboardAdministrativeApiMessage(forget())).toBe(true);
    expect(isDashboardAdministrativeApiMessage(replaced())).toBe(false);
  });
});

describe('the consumables commands', () => {
  it('send exactly the shape the bridge takes, and read the answer', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      expect(validatePanelApiMessage(message)).toBe(true);
      return message.undo ? { replaced: null } : { replaced: { at: '2026-05-14T08:30:00+00:00', by: 'Sam' } };
    });
    expect(await markConsumableReplaced(callApi, DEVICE, 'filter', { at: new Date('2026-05-14T08:30:00Z') })).toEqual({
      at: Date.parse('2026-05-14T08:30:00Z'),
      by: 'Sam',
    });
    expect(await markConsumableReplaced(callApi, DEVICE, 'filter', { undo: true })).toBeNull();
    expect(callApi.mock.calls.map(([message]) => message)).toEqual([replaced({ at: '2026-05-14T08:30:00.000Z' }), replaced({ undo: true })]);
  });

  it('throw when Home Assistant refuses', async () => {
    const callApi = vi.fn(async () => {
      throw Object.assign(new Error('Unauthorized: this user may only look.'), { code: 'unauthorized' });
    });
    await expect(markConsumableReplaced(callApi, DEVICE, 'filter')).rejects.toThrow('may only look');
    await expect(forgetConsumable(callApi, DEVICE, 'filter')).rejects.toThrow();
  });
});
