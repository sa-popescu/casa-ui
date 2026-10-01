import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The bridge that ships to Home Assistant is the fenced js block in
// docs/home-assistant-panel-bridge.md; vite.config.ts emits it verbatim as
// dist/ha-dashboard-builder-panel.js. Testing a copy of the rules would prove
// nothing, so this evaluates the real source and calls its own validators.
function loadBridgeInternals() {
  const documentation = readFileSync(
    resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'),
    'utf8',
  );
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) {
    throw new Error('The panel bridge source is missing from the documentation.');
  }
  const factory = new Function(
    `${match[1]}\nreturn { isValidRestRequest, isValidRestPath, isValidWsMessage, REQUEST_ID, PANEL_BRIDGE_PROTOCOL_VERSION, PANEL_BRIDGE_CAPABILITIES, restErrorMessage };`,
  ) as () => {
    isValidRestRequest: (method: unknown, path: unknown, data?: unknown) => boolean;
    isValidRestPath: (path: unknown) => boolean;
    isValidWsMessage: (message: unknown) => boolean;
    REQUEST_ID: RegExp;
    PANEL_BRIDGE_PROTOCOL_VERSION: number;
    PANEL_BRIDGE_CAPABILITIES: readonly string[];
    restErrorMessage: (error: unknown) => string;
  };
  return factory();
}

const bridge = loadBridgeInternals();
const PERMITTED = 'config/automation/config/kitchen_light_at_dusk_m1a2b3';

describe('panel bridge REST channel', () => {
  it('parses and still defines the custom element', () => {
    expect(typeof customElements.get('ha-dashboard-builder-panel')).toBe('function');
  });

  it('advertises the channel so an older panel file can be told apart', () => {
    expect(bridge.PANEL_BRIDGE_PROTOCOL_VERSION).toBeGreaterThanOrEqual(3);
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('automation_config');
  });

  it('accepts the three automation config methods on a permitted path', () => {
    expect(bridge.isValidRestRequest('GET', PERMITTED)).toBe(true);
    expect(bridge.isValidRestRequest('DELETE', PERMITTED)).toBe(true);
    expect(bridge.isValidRestRequest('POST', PERMITTED, { alias: 'Kitchen light' })).toBe(true);
  });

  it('refuses every method it was not opened for', () => {
    for (const method of ['PUT', 'PATCH', 'HEAD', 'OPTIONS', 'get', 'post', '']) {
      expect(bridge.isValidRestRequest(method, PERMITTED)).toBe(false);
    }
    expect(bridge.isValidRestRequest(null, PERMITTED)).toBe(false);
  });

  it('refuses a neighbouring config endpoint', () => {
    const neighbours = [
      'config/config_entries/entry',
      'config/auth/list',
      'config/script/config/one',
      'config/scene/config/one',
      'config/automation/config',
      'config/automationx/config/one',
      'config/automation/configuration/one',
      'onfig/automation/config/one',
      '/config/automation/config/one',
      'api/config/automation/config/one',
    ];
    for (const path of neighbours) {
      expect(bridge.isValidRestRequest('GET', path)).toBe(false);
      expect(bridge.isValidRestRequest('POST', path, {})).toBe(false);
      expect(bridge.isValidRestRequest('DELETE', path)).toBe(false);
    }
  });

  it('refuses a traversal or an injection inside the id', () => {
    const ids = [
      '..',
      '../../auth/providers',
      'one/../../../config/core/update',
      'one%2f..%2ftwo',
      'one/two',
      'one.yaml',
      'one?x=1',
      'one#two',
      'one two',
      '',
      'a'.repeat(129),
    ];
    for (const id of ids) {
      expect(bridge.isValidRestPath(`config/automation/config/${id}`)).toBe(false);
    }
    expect(bridge.isValidRestPath(`config/automation/config/${'a'.repeat(128)}`)).toBe(true);
  });

  it('refuses an oversized or unserializable payload', () => {
    const oversized = { alias: 'x'.repeat(70_000) };
    expect(bridge.isValidRestRequest('POST', PERMITTED, oversized)).toBe(false);

    const justUnder = { alias: 'x'.repeat(60_000) };
    expect(bridge.isValidRestRequest('POST', PERMITTED, justUnder)).toBe(true);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(bridge.isValidRestRequest('POST', PERMITTED, circular)).toBe(false);

    expect(bridge.isValidRestRequest('POST', PERMITTED, { big: BigInt(1) })).toBe(false);
    expect(bridge.isValidRestRequest('POST', PERMITTED, 'alias=x')).toBe(false);
    expect(bridge.isValidRestRequest('POST', PERMITTED, [{ alias: 'x' }])).toBe(false);
    expect(bridge.isValidRestRequest('POST', PERMITTED, undefined)).toBe(false);
  });

  it('refuses a body on the methods that must not carry one', () => {
    expect(bridge.isValidRestRequest('GET', PERMITTED, { alias: 'x' })).toBe(false);
    expect(bridge.isValidRestRequest('DELETE', PERMITTED, { alias: 'x' })).toBe(false);
    expect(bridge.isValidRestRequest('GET', PERMITTED, null)).toBe(true);
  });

  it('keeps the REST channel out of the websocket allow-list', () => {
    expect(bridge.isValidWsMessage({ type: 'config/automation/config' })).toBe(false);
    expect(bridge.isValidWsMessage({ type: 'ha-panel-call-rest' })).toBe(false);
  });

  it('correlates rest replies with the same request id discipline', () => {
    expect(bridge.REQUEST_ID.test('ha-panel-call-rest-1720000000000-abc123')).toBe(true);
    expect(bridge.REQUEST_ID.test('ha-panel-call-rest-17-abc')).toBe(false);
    expect(bridge.REQUEST_ID.test('ha-panel-call-other-1720000000000-abc')).toBe(false);
  });

  it('surfaces the reason Home Assistant refused rather than a generic failure', () => {
    // hass.callApi rejects with a plain object, not an Error.
    expect(bridge.restErrorMessage({ error: 'Response error: 401', status_code: 401 })).toBe(
      'HTTP 401',
    );
    expect(
      bridge.restErrorMessage({ status_code: 400, body: { message: 'Message malformed: bad trigger' } }),
    ).toBe('Message malformed: bad trigger');
  });
});
