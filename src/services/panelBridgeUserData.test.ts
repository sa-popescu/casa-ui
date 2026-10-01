import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import {
  buildCasaUiShellReadMessage,
  buildCasaUiShellWriteMessage,
  buildHaCoreUserDataReadMessage,
  buildHaCoreUserDataWriteMessage,
  isCasaUiShellUserData,
} from './haShellPreferences';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeSharedDocuments.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
  };
  return factory();
}

const bridge = loadBridge();

// Every message is judged by both allow-lists, the parent's and the app's:
// they have to agree, or one side would pass what the other refuses.
function allowedByBoth(message: unknown) {
  const parent = bridge.isValidWsMessage(message);
  const app = validatePanelApiMessage(message);
  expect(app, `the app and the parent agree on ${JSON.stringify(message)}`).toBe(parent);
  return parent;
}

describe('panel bridge frontend user data', () => {
  it("passes the account's sidebar choice under Casa UI's own key", () => {
    expect(allowedByBoth(buildCasaUiShellReadMessage())).toBe(true);
    expect(allowedByBoth(buildCasaUiShellWriteMessage(true))).toBe(true);
    expect(allowedByBoth(buildCasaUiShellWriteMessage(false))).toBe(true);
  });

  it('passes nothing but one boolean there', () => {
    const values: unknown[] = [
      null,
      undefined,
      true,
      'hidden',
      [],
      {},
      { hide_sidebar: 'true' },
      { hide_sidebar: 1 },
      { hide_sidebar: null },
      { hide_sidebar: true, default_panel: 'casaui' },
      { hide_sidebar: true, theme: 'dark' },
      { hideSidebar: true },
    ];
    for (const value of values) {
      expect(isCasaUiShellUserData(value)).toBe(false);
      expect(allowedByBoth({ type: 'frontend/set_user_data', key: 'casaui_shell', value })).toBe(false);
    }
  });

  it('passes the two messages only in their exact shape', () => {
    expect(allowedByBoth({ type: 'frontend/get_user_data', key: 'casaui_shell', user_id: 'someone' })).toBe(false);
    expect(allowedByBoth({ type: 'frontend/get_user_data', key: 'casaui_shell', value: { hide_sidebar: true } })).toBe(
      false,
    );
    expect(
      allowedByBoth({ type: 'frontend/set_user_data', key: 'casaui_shell', value: { hide_sidebar: true }, extra: 1 }),
    ).toBe(false);
    expect(allowedByBoth({ type: 'frontend/set_user_data', key: 'casaui_shell' })).toBe(false);
  });

  it('keeps core as it was: the default panel and its sibling fields', () => {
    expect(allowedByBoth(buildHaCoreUserDataReadMessage())).toBe(true);
    expect(
      allowedByBoth(buildHaCoreUserDataWriteMessage({ showAdvanced: true, default_panel: 'casaui' })),
    ).toBe(true);
    expect(allowedByBoth(buildHaCoreUserDataWriteMessage({ showAdvanced: true }))).toBe(true);
    expect(allowedByBoth(buildHaCoreUserDataWriteMessage({ default_panel: '../../lovelace' }))).toBe(false);
    expect(allowedByBoth({ type: 'frontend/set_user_data', key: 'core', value: { blob: 'x'.repeat(9000) } })).toBe(false);
  });

  it('refuses every other user-data key', () => {
    for (const key of ['theme', 'sidebar', 'language', 'casaui', 'casaui_shell_extra', 'CASAUI_SHELL', '', '__proto__']) {
      expect(allowedByBoth({ type: 'frontend/get_user_data', key })).toBe(false);
      expect(allowedByBoth({ type: 'frontend/set_user_data', key, value: { hide_sidebar: true } })).toBe(false);
    }
    expect(allowedByBoth({ type: 'frontend/get_user_data' })).toBe(false);
    expect(allowedByBoth({ type: 'frontend/set_user_data', value: { hide_sidebar: true } })).toBe(false);
  });
});
