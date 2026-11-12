import { describe, expect, it } from 'vitest';
import { isValidPanelRequestId, resolvePanelBridgeHeartbeatStatus, validatePanelApiMessage, validatePanelRestRequest, validatePanelServiceRequest } from '../services/panelBridgeAllowList';
import { parsePanelBridgeCapabilities, parsePanelLocale } from '../services/panelBridgePayloads';
import { sampleClientLogReport } from '../services/clientLogProtocol.fixture';

describe('Home Assistant panel bridge schema', () => {
  it('accepts only valid service names and object payloads', () => {
    expect(validatePanelServiceRequest('light', 'turn_on', { entity_id: 'light.sala' })).toBe(true);
    expect(validatePanelServiceRequest('light;drop', 'turn_on', {})).toBe(false);
    expect(validatePanelServiceRequest('light', '../turn_on', {})).toBe(false);
    expect(validatePanelServiceRequest('light', 'turn_on', 'payload')).toBe(false);
  });

  it('allows only websocket message types used by the dashboard', () => {
    expect(validatePanelApiMessage({ type: 'auth/current_user' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'config/area_registry/list' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'config/area_registry/update', area_id: 'living' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'unknown/admin_command' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/radio/stations' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: true })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/radio/favorite', uri: 'library://track/51', favorite: true })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: 1 })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: true, extra: 1 })).toBe(false);
    const tvSession = 'aB3_-'.repeat(8) + 'xyz';
    expect(validatePanelApiMessage({ type: 'casaui/tv/session' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/tv/session', session: tvSession })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/tv/session', session: `${tvSession}x` })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/tv/session', session: 'x/../y' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/tv/session', user_id: 'someone' })).toBe(false);
    // When sensors last reported: 1 to 50 distinct entity ids, nothing else.
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: ['sensor.bedroom_temperature'] })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: [] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: ['sensor.a', 'sensor.a'] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: ['sensor.a/../b'] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: Array.from({ length: 51 }, (_, i) => `sensor.s${i}`) })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/entity/last_reported', entity_ids: ['sensor.a'], user_id: 'x' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'call_service', domain: 'light', service: 'turn_on', service_data: {} })).toBe(true);
    expect(validatePanelApiMessage({ type: 'call_service', domain: 'light!', service: 'turn_on' })).toBe(false);
  });

  it('passes the frontend system data for the dashboard reset marker only', () => {
    const marker = {
      schema: 'casaui-dashboard-reset',
      version: 1,
      resetId: 'reset-123456',
      status: 'complete',
      requestedAt: '2026-08-25T10:00:00.000Z',
      completedAt: '2026-08-25T10:00:01.000Z',
      requestedByUserId: 'owner-1',
    };
    const resetKey = 'casaui.dashboard-reset.v1';
    expect(validatePanelApiMessage({ type: 'frontend/get_system_data', key: resetKey })).toBe(true);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: resetKey, value: marker })).toBe(true);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: resetKey, value: null })).toBe(true);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: resetKey, value: { schema: 'wrong' } })).toBe(false);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: resetKey })).toBe(false);
    expect(validatePanelApiMessage({ type: 'frontend/get_system_data', key: resetKey, extra: 1 })).toBe(false);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: resetKey, value: null, extra: 1 })).toBe(false);

    // The keys the shared documents lived under before 0.1.0-beta.28 are
    // neither read nor written any more: the integration keeps the documents.
    const house = {
      schema: 'casaui-house-configuration',
      version: 1,
      revision: 2,
      updatedAt: '2026-09-30T08:00:00.000Z',
      updatedByUserId: 'owner-1',
      dashboard: { storageVersion: 14, sections: [], widgets: [] },
      security: {},
      rooms: {},
    };
    const history = {
      schema: 'casaui-dashboard-revision-history',
      version: 1,
      updatedAt: '2026-08-05T10:00:00.000Z',
      entries: [],
    };
    const apps = {
      schema: 'casaui-app-configurations',
      version: 1,
      revision: 1,
      updatedAt: '2026-08-26T10:00:00.000Z',
      updatedByUserId: 'owner-1',
      apps: { irrigation: {} },
    };
    for (const [key, value] of [
      ['premium-home.shared-house.v1', house],
      ['premium-home.dashboard-revisions.v1', history],
      ['casaui.app-configurations.v1', apps],
      // Where releases before 1.0 kept the reset marker; never read or written now.
      ['premium-home.dashboard-reset.v1', marker],
    ] as const) {
      expect(validatePanelApiMessage({ type: 'frontend/get_system_data', key })).toBe(false);
      expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key, value })).toBe(false);
      expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key, value: null })).toBe(false);
    }
    expect(validatePanelApiMessage({ type: 'frontend/get_system_data', key: 'another-app.secret' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'frontend/set_system_data', key: 'another-app.secret', value: null })).toBe(false);
  });

  it('passes the shared document commands in their exact shapes only', () => {
    const fingerprint = 'ab'.repeat(32);
    const house = {
      schema: 'casaui-house-configuration',
      version: 1,
      revision: 2,
      updatedAt: '2026-09-30T08:00:00.000Z',
      updatedByUserId: 'owner-1',
      dashboard: { storageVersion: 14, sections: [], widgets: [] },
      security: {},
      rooms: {},
    };
    const apps = {
      schema: 'casaui-app-configurations',
      version: 1,
      revision: 3,
      updatedAt: '2026-09-30T08:00:00.000Z',
      updatedByUserId: 'owner-1',
      apps: { 'tv.digitv': { favourites: [] } },
    };
    const history = {
      schema: 'casaui-dashboard-revision-history',
      version: 1,
      updatedAt: '2026-09-30T08:00:00.000Z',
      entries: [],
    };

    for (const document of ['shared_house', 'dashboard_revisions', 'app_configurations']) {
      expect(validatePanelApiMessage({ type: 'casaui/config/get', document })).toBe(true);
      expect(validatePanelApiMessage({ type: 'casaui/config/set', document, value: null, expected_fingerprint: fingerprint })).toBe(true);
    }
    expect(validatePanelApiMessage({ type: 'casaui/config/get', document: 'another-app.secret' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/config/get', document: 'shared_house', key: 'x' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/config/get' })).toBe(false);

    const set = (document: string, value: unknown, expected: unknown = fingerprint) =>
      validatePanelApiMessage({ type: 'casaui/config/set', document, value, expected_fingerprint: expected });
    expect(set('shared_house', house)).toBe(true);
    expect(set('shared_house', house, null)).toBe(true);
    expect(set('app_configurations', apps)).toBe(true);
    expect(set('dashboard_revisions', history)).toBe(true);
    // The schema names written before 1.0 are refused like any other name.
    expect(set('shared_house', { ...house, schema: 'premium-home-house-configuration' })).toBe(false);
    expect(set('dashboard_revisions', { ...history, schema: 'premium-home-dashboard-revision-history' })).toBe(false);
    // A document of another kind, a malformed one, or one far too large.
    expect(set('shared_house', apps)).toBe(false);
    expect(set('app_configurations', { ...apps, apps: [] })).toBe(false);
    expect(set('dashboard_revisions', { ...history, entries: [1, 2, 3, 4, 5] })).toBe(false);
    expect(set('app_configurations', { ...apps, apps: { big: 'x'.repeat(1_100_000) } })).toBe(false);
    // A fingerprint that is not the integration's, or missing altogether.
    expect(set('shared_house', house, 'ABCD')).toBe(false);
    expect(set('shared_house', house, fingerprint.toUpperCase())).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/config/set', document: 'shared_house', value: house })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/config/set', document: 'shared_house', expected_fingerprint: null })).toBe(false);
    // No extra field rides along.
    expect(validatePanelApiMessage({
      type: 'casaui/config/set', document: 'shared_house', value: null, expected_fingerprint: null, force: true,
    })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/config/delete', document: 'shared_house' })).toBe(false);
  });

  it('recognises the shared documents capability of a newer panel bridge', () => {
    expect(parsePanelBridgeCapabilities(['shared_documents'])).toEqual(['shared_documents']);
  });

  it('passes the client error report commands in their exact shapes only', () => {
    const report = sampleClientLogReport();
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [report] })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: Array(20).fill(report) })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/list' })).toBe(true);

    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: Array(21).fill(report) })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [report], user_id: 'someone' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [{ ...report, route: '/x?token=abc' }] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [{ ...report, states: {} }] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: [{ ...report, message: 'x'.repeat(501) }] })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/report', reports: 'all' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/list', limit: 500 })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/client_log/clear' })).toBe(false);
  });

  it('mirrors the parent REST allow-list, so either end can refuse', () => {
    const permitted = 'config/automation/config/hall_light_off_m1a2b3';

    expect(validatePanelRestRequest('GET', permitted, undefined)).toBe(true);
    expect(validatePanelRestRequest('DELETE', permitted, undefined)).toBe(true);
    expect(validatePanelRestRequest('POST', permitted, { alias: 'Hall light off' })).toBe(true);

    // Any other method.
    expect(validatePanelRestRequest('PUT', permitted, { alias: 'x' })).toBe(false);
    expect(validatePanelRestRequest('post', permitted, {})).toBe(false);

    // A neighbouring config/* endpoint.
    expect(validatePanelRestRequest('GET', 'config/script/config/one', undefined)).toBe(false);
    expect(validatePanelRestRequest('GET', 'config/auth/list', undefined)).toBe(false);
    expect(validatePanelRestRequest('POST', 'config/core/update', {})).toBe(false);
    expect(validatePanelRestRequest('GET', 'config/automation/config', undefined)).toBe(false);

    // A traversal inside the id.
    expect(validatePanelRestRequest('DELETE', 'config/automation/config/..', undefined)).toBe(false);
    expect(
      validatePanelRestRequest('DELETE', 'config/automation/config/one/../../core/update', undefined),
    ).toBe(false);
    expect(validatePanelRestRequest('GET', 'config/automation/config/one%2ftwo', undefined)).toBe(false);
    expect(validatePanelRestRequest('GET', 'config/automation/config/', undefined)).toBe(false);

    // A body that is too large, unserializable, or on a method that takes none.
    expect(validatePanelRestRequest('POST', permitted, { alias: 'x'.repeat(70_000) })).toBe(false);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(validatePanelRestRequest('POST', permitted, circular)).toBe(false);
    expect(validatePanelRestRequest('POST', permitted, { big: BigInt(2) })).toBe(false);
    expect(validatePanelRestRequest('POST', permitted, undefined)).toBe(false);
    expect(validatePanelRestRequest('GET', permitted, { alias: 'x' })).toBe(false);
  });

  it('rejects malformed response correlation ids', () => {
    expect(isValidPanelRequestId('ha-panel-call-api-1720000000000-abc123')).toBe(true);
    expect(isValidPanelRequestId('ha-panel-call-rest-1720000000000-abc123')).toBe(true);
    expect(isValidPanelRequestId('other-1720000000000-abc123')).toBe(false);
    expect(isValidPanelRequestId('../request')).toBe(false);
  });

  it('separates a quiet bridge from a bridge that is no longer reachable', () => {
    expect(resolvePanelBridgeHeartbeatStatus(19_999)).toBe('connected');
    expect(resolvePanelBridgeHeartbeatStatus(20_000)).toBe('reconnecting');
    expect(resolvePanelBridgeHeartbeatStatus(39_999)).toBe('reconnecting');
    expect(resolvePanelBridgeHeartbeatStatus(40_000)).toBe('offline');
  });

  it('accepts only declared persistence capabilities from the panel bridge', () => {
    expect(parsePanelBridgeCapabilities([
      'shared_configuration',
      'app_configurations',
      'revision_history',
      'dashboard_reset_marker',
      'unknown_capability',
      42,
    ])).toEqual(['shared_configuration', 'app_configurations', 'revision_history', 'dashboard_reset_marker']);
    expect(parsePanelBridgeCapabilities(null)).toEqual([]);
  });

  it('lets the live camera have its signaling socket signed and nothing else', () => {
    expect(validatePanelApiMessage({ type: 'auth/sign_path', path: '/api/webrtc/ws' })).toBe(true);
    for (const path of [
      '/api/webrtc/ws/',
      '/api/webrtc/ws?url=bebe',
      '/api/webrtc',
      '/api/camera_proxy_stream/camera.tapo_entrance_hd_stream',
      '/api/hassio/app/entrypoint.js',
      '/auth/token',
      '',
      undefined,
    ]) {
      expect(validatePanelApiMessage({ type: 'auth/sign_path', path })).toBe(false);
    }
    // A longer-lived signature cannot be requested through the bridge.
    expect(validatePanelApiMessage({ type: 'auth/sign_path', path: '/api/webrtc/ws', expires: 86400 })).toBe(false);
  });

  it('recognises the camera and deep-link capabilities of a newer panel bridge', () => {
    expect(parsePanelBridgeCapabilities(['webrtc_signing', 'panel_route'])).toEqual(['webrtc_signing', 'panel_route']);
  });

  it('reads the Home Assistant locale from both current and legacy payload shapes', () => {
    expect(parsePanelLocale('en-GB')).toBe('en-GB');
    expect(parsePanelLocale({ language: 'fr-FR' })).toBe('fr-FR');
    expect(parsePanelLocale({ language: '' })).toBeNull();
    expect(parsePanelLocale(null)).toBeNull();
    // The profile's choice, then the server language, win over the browser's.
    expect(parsePanelLocale({ language: 'en', selected_language: null, server_language: 'ro' })).toBe('ro');
    expect(parsePanelLocale({ language: 'en', selected_language: 'fr', server_language: 'ro' })).toBe('fr');
    expect(parsePanelLocale({ language: 'en', selected_language: null, server_language: null })).toBe('en');
  });
  it('lets the panel write the default-panel preference and nothing else in user data', () => {
    // The one write this app is allowed: the `core` object, carrying a panel
    // url_path in `default_panel` alongside whatever else was already there.
    expect(validatePanelApiMessage({
      type: 'frontend/set_user_data',
      key: 'core',
      value: { showAdvanced: true, default_panel: 'casaui' },
    })).toBe(true);
    expect(validatePanelApiMessage({
      type: 'frontend/get_user_data',
      key: 'core',
    })).toBe(true);
    // Clearing the preference omits the field rather than writing a junk value.
    expect(validatePanelApiMessage({
      type: 'frontend/set_user_data',
      key: 'core',
      value: { showAdvanced: true },
    })).toBe(true);
  });

  it('refuses every user-data key other than core and casaui_shell', () => {
    for (const key of ['theme', 'sidebar', 'language', 'core_extra', '', 'CORE']) {
      expect(validatePanelApiMessage({
        type: 'frontend/set_user_data',
        key,
        value: { default_panel: 'casaui' },
      })).toBe(false);
      expect(validatePanelApiMessage({ type: 'frontend/get_user_data', key })).toBe(false);
    }
    expect(validatePanelApiMessage({ type: 'frontend/set_user_data', value: {} })).toBe(false);
  });

  it('refuses a malformed value even on the permitted key', () => {
    const malformed: unknown[] = [
      null,
      undefined,
      'core',
      42,
      [{ default_panel: 'casaui' }],
      { default_panel: '../../lovelace' },
      { default_panel: 'two words' },
      { default_panel: 7 },
      { 'default panel': 'casaui' },
      { blob: 'x'.repeat(9000) },
    ];
    for (const value of malformed) {
      expect(validatePanelApiMessage({
        type: 'frontend/set_user_data',
        key: 'core',
        value,
      })).toBe(false);
    }
  });
});
