import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HA_ADMIN_MESSAGE_TYPES } from './haAdminProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeNotifications.test.ts.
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

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the summary', { type: 'casaui/ha/summary' }, true],
  ['an orphaned entity removed', { type: 'config/entity_registry/remove', entity_id: 'switch.tapo_entrance_privacy' }, true],
  ['an entity removed without an id', { type: 'config/entity_registry/remove' }, false],
  ['an entity removed by a strange id', { type: 'config/entity_registry/remove', entity_id: '../x' }, false],
  ['an entity removed with more', { type: 'config/entity_registry/remove', entity_id: 'light.x', force: true }, false],
  ['the integrations', { type: 'casaui/ha/integrations' }, true],
  ['the integrations of one domain', { type: 'casaui/ha/integrations', domain: 'zha' }, false],
  ['a reload', { type: 'casaui/ha/integration_action', entry_id: '01JABCDEF', action: 'reload' }, true],
  ['a delete', { type: 'casaui/ha/integration_action', entry_id: '01JABCDEF', action: 'delete' }, true],
  ['an unknown action', { type: 'casaui/ha/integration_action', entry_id: '01JABCDEF', action: 'update' }, false],
  ['an entry id with a slash', { type: 'casaui/ha/integration_action', entry_id: '../x', action: 'reload' }, false],
  ['the repairs in Romanian', { type: 'casaui/ha/repairs', language: 'ro' }, true],
  ['the repairs in no language', { type: 'casaui/ha/repairs' }, false],
  ['the repairs in a path', { type: 'casaui/ha/repairs', language: '../en' }, false],
  ['a repair ignored', { type: 'casaui/ha/repair_ignore', domain: 'zha', issue_id: 'old_firmware', ignore: true }, true],
  ['a repair ignored without a choice', { type: 'casaui/ha/repair_ignore', domain: 'zha', issue_id: 'old_firmware' }, false],
  ['a repair of a strange domain', { type: 'casaui/ha/repair_ignore', domain: 'Z/HA', issue_id: 'x', ignore: true }, false],
  ['the bell', { type: 'casaui/ha/notifications' }, true],
  ['one notification dismissed', { type: 'casaui/ha/notification_dismiss', notification_id: 'config_entry_discovery' }, true],
  ['every notification dismissed', { type: 'casaui/ha/notification_dismiss', notification_id: '*' }, true],
  ['a notification id on two lines', { type: 'casaui/ha/notification_dismiss', notification_id: 'a\nb' }, false],
  ['an empty notification id', { type: 'casaui/ha/notification_dismiss', notification_id: '' }, false],
  ['the log', { type: 'casaui/ha/log' }, true],
  ['the log of one logger', { type: 'casaui/ha/log', logger: 'zha' }, false],
  ['the log cleared', { type: 'casaui/ha/log_clear' }, true],
  ['the supervisor', { type: 'casaui/ha/supervisor' }, true],
  ['the supervisor run now', { type: 'casaui/ha/supervisor_run' }, true],
  ['the supervisor journal cleared', { type: 'casaui/ha/supervisor_clear' }, true],
  ['the supervisor turned off', { type: 'casaui/ha/supervisor_set', enabled: false }, true],
  ['an entry left alone', { type: 'casaui/ha/supervisor_set', ignore: '01JABCDEF' }, true],
  ['the AI chosen', { type: 'casaui/ha/supervisor_set', ai_entity: 'ai_task.google_ai_task', ai_enabled: true }, true],
  ['the AI back to automatic', { type: 'casaui/ha/supervisor_set', ai_entity: null }, true],
  ['the supervisor set with nothing', { type: 'casaui/ha/supervisor_set' }, false],
  ['an AI fix undone', { type: 'casaui/ha/supervisor_undo', row_id: '0123456789abcdef' }, true],
  ['an undo of a bad id', { type: 'casaui/ha/supervisor_undo', row_id: '../x' }, false],
  ['an undo with more', { type: 'casaui/ha/supervisor_undo', row_id: '0123456789abcdef', all: true }, false],
  ['a question to the AI', { type: 'casaui/ha/supervisor_ask', message: 'Uită-te acum și rezolvă erorile' }, true],
  ['a question on two lines', { type: 'casaui/ha/supervisor_ask', message: 'Rezolvă\nerorile', mode: 'chat' }, true],
  ['fix now', { type: 'casaui/ha/supervisor_ask', message: 'Rezolvă erorile din jurnal', mode: 'fix' }, true],
  ['an empty question', { type: 'casaui/ha/supervisor_ask', message: '   ' }, false],
  ['a question too long', { type: 'casaui/ha/supervisor_ask', message: 'a'.repeat(1001) }, false],
  ['a question with a control character', { type: 'casaui/ha/supervisor_ask', message: 'a\u0007b' }, false],
  ['a question in another mode', { type: 'casaui/ha/supervisor_ask', message: 'x', mode: 'delete' }, false],
  ['a question with more', { type: 'casaui/ha/supervisor_ask', message: 'x', entity_id: 'light.x' }, false],
  ['the conversation cleared', { type: 'casaui/ha/supervisor_chat_clear' }, true],
  ['the conversation cleared with more', { type: 'casaui/ha/supervisor_chat_clear', all: true }, false],
  ['the supervisor set with more', { type: 'casaui/ha/supervisor_set', enabled: true, restart: true }, false],
  ['the AI as a light', { type: 'casaui/ha/supervisor_set', ai_entity: 'light.kitchen' }, false],
  ['an entry left alone by path', { type: 'casaui/ha/supervisor_set', ignore: '../x' }, false],
  ['the supervisor read with more', { type: 'casaui/ha/supervisor', all: true }, false],
  ['the backups', { type: 'casaui/ha/backups' }, true],
  ['a backup started', { type: 'casaui/ha/backup_create' }, true],
  ['a backup started with a password', { type: 'casaui/ha/backup_create', password: 'x' }, false],
  ['a backup deleted', { type: 'casaui/ha/backup_delete', backup_id: 'a1b2c3d4' }, true],
  ['a backup downloaded', { type: 'casaui/ha/backup_download', backup_id: 'a1b2c3d4' }, true],
  ['a backup id with a slash', { type: 'casaui/ha/backup_download', backup_id: 'a/../b' }, false],
  ['a backup restored by itself', { type: 'casaui/ha/backup_restore', backup_id: 'a1b2c3d4' }, true],
  ['where an automation is kept', { type: 'casaui/ha/automation_source', entity_id: 'automation.tv_off' }, true],
  ['an automation moved', { type: 'casaui/ha/automation_move', entity_id: 'automation.tv_off' }, true],
  ['a light moved', { type: 'casaui/ha/automation_move', entity_id: 'light.kitchen' }, false],
  ['an automation moved to a file', { type: 'casaui/ha/automation_move', entity_id: 'automation.tv_off', file: 'x.yaml' }, false],
  ['an automation with a path', { type: 'casaui/ha/automation_source', entity_id: 'automation.../x' }, false],
  ['the add-ons', { type: 'casaui/ha/addons' }, true],
  ['the add-ons of one repository', { type: 'casaui/ha/addons', repository: 'core' }, false],
  ['one add-on', { type: 'casaui/ha/addon', slug: 'core_mosquitto' }, true],
  ['an add-on with a path', { type: 'casaui/ha/addon', slug: '../core' }, false],
  ['an add-on with capitals', { type: 'casaui/ha/addon_logs', slug: 'Core' }, false],
  ['an add-on restarted', { type: 'casaui/ha/addon_action', slug: 'core_mosquitto', action: 'restart' }, true],
  ['an add-on updated with a backup', { type: 'casaui/ha/addon_action', slug: 'a0d7b954_vscode', action: 'update', backup: true }, true],
  ['an add-on started with a backup', { type: 'casaui/ha/addon_action', slug: 'core_mosquitto', action: 'start', backup: true }, false],
  ['an add-on rebuilt', { type: 'casaui/ha/addon_action', slug: 'core_mosquitto', action: 'rebuild' }, false],
  ['an add-on started on boot', { type: 'casaui/ha/addon_set', slug: 'core_mosquitto', boot: 'auto' }, true],
  ['an add-on watched and updated by itself', { type: 'casaui/ha/addon_set', slug: 'core_mosquitto', watchdog: true, auto_update: false }, true],
  ['an add-on set with nothing', { type: 'casaui/ha/addon_set', slug: 'core_mosquitto' }, false],
  ['an add-on started sometimes', { type: 'casaui/ha/addon_set', slug: 'core_mosquitto', boot: 'sometimes' }, false],
  ['an add-on given a network', { type: 'casaui/ha/addon_set', slug: 'core_mosquitto', network: {} }, false],
  ['an add-on configured', { type: 'casaui/ha/addon_options', slug: 'core_mosquitto', options: { logins: [] } }, true],
  ['an add-on configured with a list', { type: 'casaui/ha/addon_options', slug: 'core_mosquitto', options: [] }, false],
  ['an add-on configured at length', { type: 'casaui/ha/addon_options', slug: 'core_mosquitto', options: { x: 'a'.repeat(64_001) } }, false],
  ['an add-on log', { type: 'casaui/ha/addon_logs', slug: 'core_mosquitto' }, true],
  ['an add-on web interface', { type: 'casaui/ha/addon_ingress', slug: 'core_mosquitto' }, true],
  ['the integrations to add', { type: 'casaui/ha/flow_handlers' }, true],
  ['the integrations to add of one kind', { type: 'casaui/ha/flow_handlers', kind: 'helper' }, false],
  ['what was found', { type: 'casaui/ha/flow_progress', language: 'ro' }, true],
  ['adding an integration', { type: 'casaui/ha/flow_start', handler: 'hue', language: 'ro' }, true],
  ['adding an integration with a path', { type: 'casaui/ha/flow_start', handler: '../hue' }, false],
  ['adding an integration with a context', { type: 'casaui/ha/flow_start', handler: 'hue', context: { source: 'import' } }, false],
  ['a step answered', { type: 'casaui/ha/flow_step', flow_id: '01JABCDEF', user_input: { host: '10.0.0.2', port: 80, ssl: false, advanced: { timeout: 5 } } }, true],
  ['a step read again', { type: 'casaui/ha/flow_step', flow_id: '01JABCDEF' }, true],
  ['a step answered two levels deep', { type: 'casaui/ha/flow_step', flow_id: '01JABCDEF', user_input: { a: { b: { c: 1 } } } }, false],
  ['a step with a strange field', { type: 'casaui/ha/flow_step', flow_id: '01JABCDEF', user_input: { 'a b': 1 } }, false],
  ['a step at length', { type: 'casaui/ha/flow_step', flow_id: '01JABCDEF', user_input: { a: 'x'.repeat(32_001) } }, false],
  ['a setup stopped', { type: 'casaui/ha/flow_abort', flow_id: '01JABCDEF' }, true],
  ['a found device ignored', { type: 'casaui/ha/flow_ignore', flow_id: '01JABCDEF' }, true],
  ['the accounts', { type: 'casaui/ha/users' }, true],
  ['an account created', { type: 'casaui/ha/user_create', name: 'Ana', username: 'ana', password: 'secret', admin: false, local_only: true }, true],
  ['an account created in a group', { type: 'casaui/ha/user_create', name: 'Ana', username: 'ana', password: 'secret', group_ids: ['system-admin'] }, false],
  ['an account with a strange username', { type: 'casaui/ha/user_create', name: 'Ana', username: 'a b', password: 'secret' }, false],
  ['an account switched off', { type: 'casaui/ha/user_update', user_id: 'abc123', active: false }, true],
  ['an account changed with nothing', { type: 'casaui/ha/user_update', user_id: 'abc123' }, false],
  ['an account made owner', { type: 'casaui/ha/user_update', user_id: 'abc123', is_owner: true }, false],
  ['a password set', { type: 'casaui/ha/user_password', user_id: 'abc123', password: 'new-one' }, true],
  ['an empty password', { type: 'casaui/ha/user_password', user_id: 'abc123', password: '' }, false],
  ['an account deleted', { type: 'casaui/ha/user_delete', user_id: 'abc123' }, true],
  ['a backup restored', { type: 'casaui/ha/backup_restore', backup_id: 'abc123', everything: true, password: 'p' }, true],
  ['a backup restored from one place', { type: 'casaui/ha/backup_restore', backup_id: 'abc123', agent_id: 'cloud.cloud' }, false],
  ['the energy dashboard', { type: 'casaui/ha/energy' }, true],
  ['an energy device followed', { type: 'casaui/ha/energy_device', statistic_id: 'sensor.fridge_energy', add: true, name: 'Fridge' }, true],
  ['an energy device with a path', { type: 'casaui/ha/energy_device', statistic_id: '../x', add: true }, false],
  ['the energy sources replaced', { type: 'casaui/ha/energy_device', statistic_id: 'sensor.a', add: true, energy_sources: [] }, false],
  ['the network', { type: 'casaui/ha/network' }, true],
  ['the addresses set', { type: 'casaui/ha/network_urls', internal_url: 'http://192.168.1.2:8123', external_url: 'https://home.example.org' }, true],
  ['an address cleared', { type: 'casaui/ha/network_urls', external_url: '' }, true],
  ['an address with a path', { type: 'casaui/ha/network_urls', external_url: 'https://evil.example/login' }, false],
  ['an address with a password', { type: 'casaui/ha/network_urls', external_url: 'https://a:b@home.example.org' }, false],
  ['an address of another kind', { type: 'casaui/ha/network_urls', external_url: 'javascript:alert(1)' }, false],
  ['no address at all', { type: 'casaui/ha/network_urls' }, false],
  ['the adapters chosen', { type: 'casaui/ha/network_adapters', adapters: ['eth0'] }, true],
  ['the adapters set to automatic', { type: 'casaui/ha/network_adapters', adapters: [] }, true],
  ['an adapter with a space', { type: 'casaui/ha/network_adapters', adapters: ['eth 0'] }, false],
  ['the voice', { type: 'casaui/ha/voice' }, true],
  ['a preferred assistant', { type: 'casaui/ha/voice_preferred', pipeline_id: '01JPIPE' }, true],
  ['the voice given a light', { type: 'casaui/ha/voice_expose', entity_ids: ['light.kitchen'], expose: true }, true],
  ['the voice given nothing', { type: 'casaui/ha/voice_expose', entity_ids: [], expose: true }, false],
  ['the voice given another assistant', { type: 'casaui/ha/voice_expose', entity_ids: ['light.kitchen'], expose: true, assistant: 'cloud.alexa' }, false],
  ['a template', { type: 'casaui/ha/template', template: "{{ states('sun.sun') }}" }, true],
  ['a template at length', { type: 'casaui/ha/template', template: 'x'.repeat(20_001) }, false],
  ['an action', { type: 'casaui/ha/action', domain: 'light', service: 'turn_on', data: { entity_id: 'light.kitchen' } }, true],
  ['an action with a list for data', { type: 'casaui/ha/action', domain: 'light', service: 'turn_on', data: [] }, false],
  ['an action with a dotted name', { type: 'casaui/ha/action', domain: 'light.x', service: 'turn_on' }, false],
  ['the configuration checked', { type: 'casaui/ha/server', action: 'check_config' }, true],
  ['Home Assistant restarted', { type: 'casaui/ha/server', action: 'restart' }, true],
  ['Home Assistant stopped', { type: 'casaui/ha/server', action: 'stop' }, false],
  ['the store', { type: 'casaui/ha/store' }, true],
  ['an add-on installed', { type: 'casaui/ha/store_install', slug: 'core_samba' }, true],
  ['an add-on installed in a version', { type: 'casaui/ha/store_install', slug: 'core_samba', version: '1' }, false],
];

describe('panel bridge: Home Assistant settings', () => {
  it('allows the same commands on both sides, and only to administrators in the app', () => {
    for (const type of HA_ADMIN_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(true);
    }
    expect([...bridge.ALLOWED_WS_TYPES].filter((type) => type.startsWith('casaui/ha/')).sort()).toEqual(
      [...HA_ADMIN_MESSAGE_TYPES].sort(),
    );
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});
