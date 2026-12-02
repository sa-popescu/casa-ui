import { sampleClientLogReport } from './clientLogProtocol.fixture';

// Messages a Casa UI page might try to send to Home Assistant, one family at
// a time, each with whether it may leave the app. The table is for tests that
// ask a whole connection: the panelBridge tests hold the fine print of every
// shape, this one holds a few of each kind, and above all the ones that must
// never get through.

export type PanelMessageSample = {
  family: string;
  name: string;
  message: Record<string, unknown>;
  allowed: boolean;
};

export type PanelServiceSample = {
  name: string;
  domain: string;
  service: string;
  data: Record<string, unknown>;
  allowed: boolean;
};

const DEVICE_ID = '0123456789abcdef0123456789abcdef';
const RADIO_STREAM = '/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F51';

function samples(family: string, rows: Array<[string, Record<string, unknown>, boolean]>): PanelMessageSample[] {
  return rows.map(([name, message, allowed]) => ({ family, name, message, allowed }));
}

export const PANEL_MESSAGE_SAMPLES: PanelMessageSample[] = [
  ...samples('registries', [
    ['the area list', { type: 'config/area_registry/list' }, true],
    ['the entity list for display', { type: 'config/entity_registry/list_for_display' }, true],
    ['the device list', { type: 'config/device_registry/list' }, true],
    ['a renamed area', { type: 'config/area_registry/update', area_id: 'kitchen', name: 'Kitchen' }, true],
    ['the signed-in user', { type: 'auth/current_user' }, true],
    // An entity no integration provides any more, from a device's page.
    ['an entity removed', { type: 'config/entity_registry/remove', entity_id: 'light.kitchen' }, true],
    ['an entity removed with more', { type: 'config/entity_registry/remove', entity_id: 'light.kitchen', force: true }, false],
    ['a device removed', { type: 'config/device_registry/remove_config_entry', device_id: 'abc', config_entry_id: 'def' }, false],
    // The general settings, for administrators (Settings › Home Assistant ›
    // General): the home's name and place, never its addresses.
    ['the home renamed', { type: 'config/core/update', location_name: 'Elsewhere' }, true],
    ['the core addresses', { type: 'config/core/update', external_url: 'https://elsewhere.example' }, false],
    ['a helper deleted', { type: 'input_boolean/delete', input_boolean_id: 'guests' }, true],
    ['a helper given a field it does not take', { type: 'input_boolean/create', name: 'Guests', script: 'x' }, false],
  ]),
  ...samples('shared documents', [
    ['a read', { type: 'casaui/config/get', document: 'shared_house' }, true],
    ['a cleared document', { type: 'casaui/config/set', document: 'app_configurations', value: null, expected_fingerprint: null }, true],
    ['a read of an unknown document', { type: 'casaui/config/get', document: 'secrets' }, false],
    ['a read with something added', { type: 'casaui/config/get', document: 'shared_house', scope: 'all' }, false],
    ['a write without the fingerprint it was based on', { type: 'casaui/config/set', document: 'shared_house', value: null }, false],
  ]),
  ...samples('devices', [
    ['the device list', { type: 'casaui/device/list' }, true],
    ['a reload', { type: 'casaui/device/command', device_id: DEVICE_ID, command: 'reload' }, true],
    ['a reload with a route', { type: 'casaui/device/command', device_id: DEVICE_ID, command: 'reload', route: '/home' }, false],
    ['a command for a short id', { type: 'casaui/device/command', device_id: 'abc', command: 'reload' }, false],
    ['a command nobody defined', { type: 'casaui/device/command', device_id: DEVICE_ID, command: 'shell' }, false],
  ]),
  ...samples('music', [
    ['albums', { type: 'casaui/music/browse', kind: 'albums', page: 0 }, true],
    ['a search', { type: 'casaui/music/search', query: 'queen' }, true],
    ['a kind nobody defined', { type: 'casaui/music/browse', kind: 'everything', page: 0 }, false],
  ]),
  ...samples('signed paths', [
    ['the camera signalling socket', { type: 'auth/sign_path', path: '/api/webrtc/ws' }, true],
    ['one radio station', { type: 'auth/sign_path', path: RADIO_STREAM }, true],
    ['a path of another kind', { type: 'auth/sign_path', path: '/api/config/automation/config/morning' }, false],
    ['the token endpoint', { type: 'auth/sign_path', path: '/auth/token' }, false],
    ['a way out of the radio path', { type: 'auth/sign_path', path: '/api/casaui/radio/stream/../../auth/token?uri=library%3A%2F%2Fradio%2F51' }, false],
    ['a signature that lasts a day', { type: 'auth/sign_path', path: '/api/webrtc/ws', expires: 86400 }, false],
  ]),
  ...samples('sessions', [
    ['a long-lived token', { type: 'auth/long_lived_access_token', client_name: 'Casa UI', lifespan: 365 }, false],
    ['the refresh tokens of the account', { type: 'auth/refresh_tokens' }, false],
    ['a refresh token deleted', { type: 'auth/delete_refresh_token', refresh_token_id: 'abc' }, false],
    ['every other session signed out', { type: 'auth/delete_all_refresh_tokens' }, false],
  ]),
  ...samples('user data', [
    ['the sidebar choice read', { type: 'frontend/get_user_data', key: 'casaui_shell' }, true],
    ['the sidebar choice written', { type: 'frontend/set_user_data', key: 'casaui_shell', value: { hide_sidebar: true } }, true],
    ['another key read', { type: 'frontend/get_user_data', key: 'sidebar' }, false],
    ['the theme written', { type: 'frontend/set_user_data', key: 'theme', value: { theme: 'dark' } }, false],
    ['the sidebar choice with something added', { type: 'frontend/set_user_data', key: 'casaui_shell', value: { hide_sidebar: true, extra: 1 } }, false],
    ['the account look read', { type: 'frontend/get_user_data', key: 'casaui_preferences' }, true],
    ['the account look written', { type: 'frontend/set_user_data', key: 'casaui_preferences', value: { theme: 'dark', background: 'ocean-mist', look: { weatherScene: 'still', weatherGlass: false, activeTiles: 'filled' }, hidden_menu: ['tv'] } }, true],
    ['the account look with an unknown theme', { type: 'frontend/set_user_data', key: 'casaui_preferences', value: { theme: 'neon', background: 'ocean-mist', look: { weatherScene: 'still', weatherGlass: false, activeTiles: 'filled' }, hidden_menu: [] } }, false],
    ['the account look with something added', { type: 'frontend/set_user_data', key: 'casaui_preferences', value: { theme: 'dark', background: 'ocean-mist', look: { weatherScene: 'still', weatherGlass: false, activeTiles: 'filled' }, hidden_menu: [], extra: 1 } }, false],
    ['the account look hiding an unknown entry', { type: 'frontend/set_user_data', key: 'casaui_preferences', value: { theme: 'dark', background: 'ocean-mist', look: { weatherScene: 'still', weatherGlass: false, activeTiles: 'filled' }, hidden_menu: ['settings'] } }, false],
  ]),
  ...samples('client log', [
    ['one report', { type: 'casaui/client_log/report', reports: [sampleClientLogReport()] }, true],
    ['the list', { type: 'casaui/client_log/list' }, true],
    ['no report at all', { type: 'casaui/client_log/report', reports: [] }, false],
  ]),
  ...samples('service calls as messages', [
    ['a light turned on', { type: 'call_service', domain: 'light', service: 'turn_on', service_data: { entity_id: 'light.kitchen' } }, true],
    ['a domain with a dot', { type: 'call_service', domain: 'light.kitchen', service: 'turn_on' }, false],
  ]),
  ...samples('everything else', [
    // The connection subscribes and pings for itself; no caller does.
    ['every state change', { type: 'subscribe_events', event_type: 'state_changed' }, false],
    ['a ping', { type: 'ping' }, false],
    ['a script made up on the spot', { type: 'execute_script', sequence: [{ service: 'homeassistant.stop' }] }, false],
    ['the Supervisor', { type: 'supervisor/api', endpoint: '/host/reboot', method: 'post' }, false],
    ['a template rendered', { type: 'render_template', template: '{{ states }}' }, false],
    ['no type', { domain: 'light', service: 'turn_on' }, false],
  ]),
];

export const PANEL_SERVICE_SAMPLES: PanelServiceSample[] = [
  { name: 'a light turned on', domain: 'light', service: 'turn_on', data: { entity_id: 'light.kitchen' }, allowed: true },
  { name: 'a volume set', domain: 'media_player', service: 'volume_set', data: { entity_id: 'media_player.tv', volume_level: 0.4 }, allowed: true },
  { name: 'a service name with a space', domain: 'light', service: 'turn on', data: {}, allowed: false },
  { name: 'a domain in capitals', domain: 'Light', service: 'turn_on', data: {}, allowed: false },
  { name: 'a domain and an entity in one', domain: 'light.kitchen', service: 'turn_on', data: {}, allowed: false },
  { name: 'data that is a list', domain: 'light', service: 'turn_on', data: [] as unknown as Record<string, unknown>, allowed: false },
];
