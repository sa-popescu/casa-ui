import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HassEntities } from 'home-assistant-js-websocket';
import { mapHassEntitiesToMock, normalizeHassUrl } from '../services/haLive';
import { createHaEntityStore } from '../services/haEntityStore';
import { registryKindForEvent, type HaRegistryKind } from '../services/haRegistryService';
import { useI18n } from '../i18n/I18nProvider';
import { panelTransportCapabilities } from '../services/haTransport';
import type { HaArea, HaConnectionStatus } from './useHaLiveConnection';
import { parseSharedHouseConfiguration } from '../services/dashboardConfigurationRepository';
import { parseDashboardRevisionHistory } from '../services/dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  parseDashboardResetMarker,
} from '../services/dashboardReset';
import { parseSharedAppConfigurationsDocument } from '../services/haAppConfigurationsRepository';
import {
  CASA_UI_SHELL_USER_DATA_KEY,
  HA_FRONTEND_CORE_USER_DATA_KEY,
  isCasaUiShellUserData,
  isHaFrontendCoreUserData,
} from '../services/haShellPreferences';
import {
  SHARED_DOCUMENT_GET_TYPE,
  SHARED_DOCUMENT_MAX_CHARS,
  SHARED_DOCUMENT_SET_TYPE,
  isSharedDocumentFingerprint,
  isSharedDocumentId,
  type SharedDocumentId,
} from '../services/haSharedDocuments';
import {
  CLIENT_LOG_LIST_TYPE,
  CLIENT_LOG_REPORT_TYPE,
  isValidClientLogListMessage,
  isValidClientLogReportMessage,
} from '../services/clientLogProtocol';
import {
  ENERGY_STATISTICS_MESSAGE_TYPES,
  isValidEnergyStatisticsMessage,
} from '../services/energyStatisticsProtocol';
import {
  HOUSE_MODES_ACTIVATE_TYPE,
  HOUSE_MODES_GET_TYPE,
  HOUSE_MODES_SET_TYPE,
  isValidHouseModesActivateMessage,
  isValidHouseModesGetMessage,
  isValidHouseModesSetMessage,
} from '../services/houseModes';
import {
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  NOTIFICATIONS_TEST_TYPE,
  isValidNotificationsReadMessage,
  isValidNotificationsSetMessage,
  isValidNotificationsTestMessage,
} from '../services/notificationRulesProtocol';
import { DEVICE_MESSAGE_TYPES, isDeviceMessageType, isValidDeviceMessage } from '../services/deviceProtocol';
import { MUSIC_MESSAGE_TYPES, isMusicMessageType, isValidMusicMessage } from '../services/musicProtocol';
import { LAST_REPORTED_TYPE, isValidLastReportedMessage } from '../services/entityReports';
import { useClientLogTransport } from './useClientLogTransport';
import { isRecord } from '../utils/values';

type HaPanelPayloadBase = {
  type: string;
};

type HaPanelContextPayload = HaPanelPayloadBase & {
  type: 'ha-panel-context';
  hassUrl?: unknown;
  user?: unknown;
  locale?: unknown;
  // Home Assistant's own websocket (protocol 6); absent from older parents.
  connected?: unknown;
  bridgeProtocolVersion?: unknown;
  capabilities?: unknown;
};

type HaPanelSnapshotPayload = HaPanelPayloadBase & {
  type: 'ha-panel-snapshot';
  hassUrl?: unknown;
  user?: unknown;
  locale?: unknown;
  connected?: unknown;
  bridgeProtocolVersion?: unknown;
  capabilities?: unknown;
  states?: unknown;
  areas?: unknown;
};

type HaPanelStateChangedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-state-changed';
  entityId?: unknown;
  state?: unknown;
};

// Protocol 6: every change of a short window in one message.
type HaPanelStatesChangedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-states-changed';
  changes?: unknown;
};

type HaPanelCallServiceResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-service-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
};

type HaPanelCallApiResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-api-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
  result?: unknown;
};

type HaPanelCallRestResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-rest-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
  result?: unknown;
};

// Protocol 7: which registries Home Assistant reported as changed, by event
// type only; the rows are read again through the call-api allow-list.
type HaPanelRegistryUpdatedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-registry-updated';
  eventTypes?: unknown;
};

export type HaRestMethod = 'GET' | 'POST' | 'DELETE';

type PendingRequestRecord = {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
  timeoutId: ReturnType<typeof globalThis.setTimeout>;
};

// How long a request waits for its answer. The direct websocket gives its own
// requests the same time (useHaLiveConnection).
export const REQUEST_TIMEOUT_MS = 15000;
const BRIDGE_HEARTBEAT_INTERVAL_MS = 10_000;
const BRIDGE_RECONNECTING_AFTER_MS = 20_000;
const BRIDGE_OFFLINE_AFTER_MS = 40_000;
const HA_NAME_PATTERN = /^[a-z0-9_]+$/;
export const HA_ENTITY_ID_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const REQUEST_ID_PATTERN = /^ha-panel-call-(?:service|api|rest)-\d{10,}-[a-z0-9]+$/;
export const MAX_BRIDGE_STATES = 20_000;
const PANEL_BRIDGE_CAPABILITIES = new Set([
  'shared_configuration',
  'app_configurations',
  'revision_history',
  'dashboard_reset_marker',
  'automation_config',
  'webrtc_signing',
  'panel_route',
  'radio_stream',
  'ha_connection',
  'batched_states',
  'heartbeat_ping',
  'live_areas',
  'shared_documents',
  'registry_events',
]);

// The registries whose change a parent may report (protocol 7), each once.
export function parsePanelRegistryEventKinds(value: unknown): HaRegistryKind[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<HaRegistryKind>();
  for (const entry of value.slice(0, 16)) {
    const kind = registryKindForEvent(entry);
    if (kind) kinds.add(kind);
  }
  return [...kinds];
}

// The single path the dashboard may ask Home Assistant to sign: the signaling
// socket of the WebRTC Camera integration. Mirrors WEBRTC_SIGNALING_PATH in
// docs/home-assistant-panel-bridge.md.
export const HA_PANEL_WEBRTC_SIGNALING_PATH = '/api/webrtc/ws';
// The Casa UI radio relay of one Music Assistant library station, the other
// path that may be signed. Mirrors RADIO_STREAM_PATH in the bridge doc.
export const HA_PANEL_RADIO_STREAM_PATH = /^\/api\/casaui\/radio\/stream\?uri=library%3A%2F%2Fradio%2F\d{1,9}$/;

export function parsePanelBridgeCapabilities(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is string => typeof entry === 'string' && PANEL_BRIDGE_CAPABILITIES.has(entry),
  );
}

/**
 * The language Casa UI should follow from the panel's locale: the one chosen
 * in the user's Home Assistant profile, else the server language, else what
 * Home Assistant is showing (the browser's language). Older parent scripts
 * send only the locale object or a plain string.
 */
export function parsePanelLocale(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (value && typeof value === 'object') {
    const { selected_language: selected, server_language: server } = value as {
      selected_language?: unknown;
      server_language?: unknown;
    };
    for (const candidate of [selected, server]) {
      if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate.trim();
    }
  }
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { language?: unknown }).language === 'string' &&
    (value as { language: string }).language.trim().length > 0
  ) {
    return (value as { language: string }).language.trim();
  }
  return null;
}

export const HA_PANEL_ALLOWED_API_TYPES = new Set([
  'auth/current_user',
  'auth/list',
  // Only for HA_PANEL_WEBRTC_SIGNALING_PATH and HA_PANEL_RADIO_STREAM_PATH,
  // see validatePanelApiMessage.
  'auth/sign_path',
  'config/auth/list',
  'get_services',
  'weather/get_forecasts',
  'call_service',
  // Home Assistant's energy settings and long-term statistics, read-only
  // (see validatePanelApiMessage and energyStatisticsProtocol.ts).
  ...ENERGY_STATISTICS_MESSAGE_TYPES,
  'history/history_during_period',
  'logbook/get_events',
  // House health, read-only (pages/settings/houseHealth/houseHealthPayloads.ts):
  // every integration entry's state, and the ZHA network, which Home
  // Assistant answers administrators only. Exactly { type } each.
  'config_entries/get',
  'zha/devices',
  'config/entity_registry/list',
  'config/entity_registry/list_for_display',
  'config/entity_registry/update',
  'config/device_registry/list',
  'config/device_registry/list_for_display',
  'config/device_registry/update',
  'config/label_registry/list',
  'config/label_registry/list_for_display',
  'config/area_registry/list',
  'config/area_registry/create',
  'config/area_registry/update',
  'config/area_registry/delete',
  'config/floor_registry/list',
  'config/floor_registry/create',
  'config/floor_registry/update',
  'config/floor_registry/reorder',
  'config/floor_registry/delete',
  // Only the dashboard reset marker (see validatePanelApiMessage): the layout,
  // its archive and the app configurations are the integration's shared
  // documents below.
  'frontend/get_system_data',
  'frontend/set_system_data',
  // Per-user frontend preferences. Both are locked to two keys below: `core`,
  // the object Home Assistant keeps `default_panel` in, and Casa UI's own
  // `casaui_shell`, which holds exactly { hide_sidebar: boolean }.
  'frontend/get_user_data',
  'frontend/set_user_data',
  // The Casa UI integration's radio station list, and a station's favourite
  // in Music Assistant (one library station only, see validatePanelApiMessage).
  'casaui/radio/stations',
  'casaui/radio/favorite',
  // A session with the Casa UI TV relay, new or renewed (see validatePanelApiMessage).
  'casaui/tv/session',
  // When up to 50 sensors last reported, read-only (see entityReports.ts).
  LAST_REPORTED_TYPE,
  // Casa UI's shared documents, read and written with compare-and-set by the
  // integration (see validatePanelApiMessage and haSharedDocuments.ts).
  SHARED_DOCUMENT_GET_TYPE,
  SHARED_DOCUMENT_SET_TYPE,
  // Client error reports: any user sends, administrators list (see
  // validatePanelApiMessage and clientLogProtocol.ts).
  CLIENT_LOG_REPORT_TYPE,
  CLIENT_LOG_LIST_TYPE,
  // House modes: anyone reads and activates, administrators change them
  // (see validatePanelApiMessage and houseModes.ts).
  HOUSE_MODES_GET_TYPE,
  HOUSE_MODES_SET_TYPE,
  HOUSE_MODES_ACTIVATE_TYPE,
  // Notification rules the integration runs: administrators only, except
  // the members' read-only summary (see validatePanelApiMessage and
  // notificationRulesProtocol.ts).
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_TEST_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  // The Music Assistant library: any user browses, searches, plays (an album
  // or playlist also from one of its tracks), reads or skips a player's queue
  // and marks podcast episodes played (see validatePanelApiMessage and
  // musicProtocol.ts).
  ...MUSIC_MESSAGE_TYPES,
  // Browsers that opted in as devices: any user registers this one, waits
  // for its commands and sends the others a reload, a page or a message
  // (see validatePanelApiMessage and deviceProtocol.ts).
  ...DEVICE_MESSAGE_TYPES,
]);

// The shape each shared document must have to be written, like the parent's
// SHARED_DOCUMENTS in the bridge doc.
const HA_PANEL_SHARED_DOCUMENT_PARSERS: Record<SharedDocumentId, (value: unknown) => boolean> = {
  shared_house: (value) => parseSharedHouseConfiguration(value) !== null,
  dashboard_revisions: (value) =>
    isRecord(value) &&
    Array.isArray(value.entries) &&
    value.entries.length <= 4 &&
    parseDashboardRevisionHistory(value) !== null,
  app_configurations: (value) => parseSharedAppConfigurationsDocument(value) !== null,
};

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

function isValidSharedDocumentWrite(message: Record<string, unknown>) {
  if (!isSharedDocumentId(message.document)) return false;
  if (!hasOnlyKeys(message, ['type', 'document', 'value', 'expected_fingerprint'])) return false;
  if (!('value' in message) || !('expected_fingerprint' in message)) return false;
  if (message.expected_fingerprint !== null && !isSharedDocumentFingerprint(message.expected_fingerprint)) {
    return false;
  }
  if (message.value === null) return true;
  if (!HA_PANEL_SHARED_DOCUMENT_PARSERS[message.document](message.value)) return false;
  try {
    const encoded = JSON.stringify(message.value);
    return typeof encoded === 'string' && encoded.length <= SHARED_DOCUMENT_MAX_CHARS;
  } catch {
    return false;
  }
}

// The one kind of item a radio favourite may name. Mirrors LIBRARY_RADIO_URI
// in the bridge doc.
const HA_PANEL_LIBRARY_RADIO_URI = /^library:\/\/radio\/\d{1,9}$/;
// A TV relay session id, sent back to renew it. Mirrors TV_SESSION_ID in the bridge doc.
const HA_PANEL_TV_SESSION_ID = /^[A-Za-z0-9_-]{43}$/;

// The REST channel mirrors the allow-list in docs/home-assistant-panel-bridge.md.
// Automation CRUD has no websocket command in Home Assistant: the only writer is
// the EditIdBasedConfigView registered by components/config/automation.py. This
// is the one route family that reaches it, and nothing else may pass.
export const HA_PANEL_AUTOMATION_CONFIG_PREFIX = 'config/automation/config/';
export const HA_PANEL_REST_MAX_PAYLOAD_CHARS = 65_536;
const HA_PANEL_REST_METHODS = new Set<HaRestMethod>(['GET', 'POST', 'DELETE']);
// No "/", "." or "%" in the id, so no sibling config/* endpoint and no traversal
// can be expressed through it.
const HA_PANEL_REST_CONFIG_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const HA_PANEL_REST_MAX_PATH_LENGTH = 200;

export function isHaPanelAutomationConfigPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > HA_PANEL_REST_MAX_PATH_LENGTH) {
    return false;
  }
  if (!path.startsWith(HA_PANEL_AUTOMATION_CONFIG_PREFIX)) {
    return false;
  }
  return HA_PANEL_REST_CONFIG_ID_PATTERN.test(
    path.slice(HA_PANEL_AUTOMATION_CONFIG_PREFIX.length),
  );
}

export function validatePanelRestRequest(method: unknown, path: unknown, data: unknown) {
  if (typeof method !== 'string' || !HA_PANEL_REST_METHODS.has(method as HaRestMethod)) {
    return false;
  }
  if (!isHaPanelAutomationConfigPath(path)) {
    return false;
  }
  if (method !== 'POST') {
    return data === undefined || data === null;
  }
  if (!isRecord(data)) {
    return false;
  }
  try {
    const encoded = JSON.stringify(data);
    return typeof encoded === 'string' && encoded.length <= HA_PANEL_REST_MAX_PAYLOAD_CHARS;
  } catch {
    // A circular structure or a BigInt cannot cross the postMessage boundary as
    // an automation config, so it is refused rather than half-sent.
    return false;
  }
}

export function resolvePanelBridgeHeartbeatStatus(elapsedMs: number): 'connected' | 'reconnecting' | 'offline' {
  if (elapsedMs >= BRIDGE_OFFLINE_AFTER_MS) {
    return 'offline';
  }
  if (elapsedMs >= BRIDGE_RECONNECTING_AFTER_MS) {
    return 'reconnecting';
  }
  return 'connected';
}

export function isValidPanelRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 160 && REQUEST_ID_PATTERN.test(value);
}

export function validatePanelServiceRequest(
  domain: unknown,
  service: unknown,
  serviceData: unknown,
) {
  return (
    typeof domain === 'string' && HA_NAME_PATTERN.test(domain) &&
    typeof service === 'string' && HA_NAME_PATTERN.test(service) &&
    isRecord(serviceData)
  );
}

export function validatePanelApiMessage(message: unknown): message is Record<string, unknown> {
  if (!isRecord(message) || typeof message.type !== 'string' || !HA_PANEL_ALLOWED_API_TYPES.has(message.type)) {
    return false;
  }
  if (message.type === 'call_service') {
    return validatePanelServiceRequest(message.domain, message.service, message.service_data ?? {});
  }
  if ((ENERGY_STATISTICS_MESSAGE_TYPES as readonly string[]).includes(message.type)) {
    // Read-only: energy/get_prefs and energy/info exactly { type },
    // recorder/list_statistic_ids { type } or { type, statistic_type }, and
    // recorder/statistics_during_period in its documented query shape.
    return isValidEnergyStatisticsMessage(message);
  }
  if (message.type === 'frontend/get_system_data') {
    // Exactly { type, key } for the dashboard reset marker, the one Casa UI
    // key left in the frontend system data (dashboardReset.ts).
    return message.key === HA_DASHBOARD_RESET_MARKER_KEY && hasOnlyKeys(message, ['type', 'key']);
  }
  if (message.type === 'frontend/set_system_data') {
    // Exactly { type, key, value }: a reset marker, or null to remove it.
    return (
      message.key === HA_DASHBOARD_RESET_MARKER_KEY &&
      hasOnlyKeys(message, ['type', 'key', 'value']) &&
      'value' in message &&
      (message.value === null || parseDashboardResetMarker(message.value) !== null)
    );
  }
  if (message.type === 'config_entries/get' || message.type === 'zha/devices') {
    // Exactly { type }: the whole list, no filter, nothing that writes.
    return hasOnlyKeys(message, ['type']);
  }
  if (message.type === 'frontend/get_user_data') {
    // Exactly { type, key } for Casa UI's own key.
    if (message.key === CASA_UI_SHELL_USER_DATA_KEY) return hasOnlyKeys(message, ['type', 'key']);
    return message.key === HA_FRONTEND_CORE_USER_DATA_KEY;
  }
  if (message.type === 'auth/sign_path') {
    // Exactly { type, path }: no other path, and no custom expiry.
    return (
      typeof message.path === 'string' &&
      (message.path === HA_PANEL_WEBRTC_SIGNALING_PATH || HA_PANEL_RADIO_STREAM_PATH.test(message.path)) &&
      Object.keys(message).every((key) => key === 'type' || key === 'path')
    );
  }
  if (message.type === 'casaui/radio/favorite') {
    // Exactly { type, uri, favorite }: one library station, on or off.
    return (
      typeof message.uri === 'string' &&
      HA_PANEL_LIBRARY_RADIO_URI.test(message.uri) &&
      typeof message.favorite === 'boolean' &&
      Object.keys(message).every((key) => key === 'type' || key === 'uri' || key === 'favorite')
    );
  }
  if (message.type === 'casaui/tv/session') {
    // Exactly { type } or { type, session }: a new relay session or a renewal.
    return (
      (message.session === undefined ||
        (typeof message.session === 'string' && HA_PANEL_TV_SESSION_ID.test(message.session))) &&
      Object.keys(message).every((key) => key === 'type' || key === 'session')
    );
  }
  if (message.type === LAST_REPORTED_TYPE) {
    // Exactly { type, entity_ids }: 1 to 50 distinct entity ids.
    return isValidLastReportedMessage(message);
  }
  if (message.type === SHARED_DOCUMENT_GET_TYPE) {
    // Exactly { type, document }, for one of the three shared documents.
    return isSharedDocumentId(message.document) && hasOnlyKeys(message, ['type', 'document']);
  }
  if (message.type === SHARED_DOCUMENT_SET_TYPE) {
    // Exactly { type, document, value, expected_fingerprint }: a whole document
    // of that kind (or null to clear it) and the fingerprint it was based on.
    return isValidSharedDocumentWrite(message);
  }
  if (message.type === CLIENT_LOG_REPORT_TYPE) {
    // Exactly { type, reports }: 1-20 reports, each exactly the documented
    // fields within their limits (4 KB, no query strings in the route).
    return isValidClientLogReportMessage(message);
  }
  if (message.type === CLIENT_LOG_LIST_TYPE) {
    // Exactly { type }.
    return isValidClientLogListMessage(message);
  }
  if (message.type === HOUSE_MODES_GET_TYPE) {
    // Exactly { type }.
    return isValidHouseModesGetMessage(message);
  }
  if (message.type === HOUSE_MODES_SET_TYPE) {
    // Exactly { type, modes, expected_fingerprint }: every mode and action of
    // the shape the integration stores, at most 64 KiB.
    return isValidHouseModesSetMessage(message);
  }
  if (message.type === HOUSE_MODES_ACTIVATE_TYPE) {
    // Exactly { type, mode_id }.
    return isValidHouseModesActivateMessage(message);
  }
  if (
    message.type === NOTIFICATIONS_GET_TYPE ||
    message.type === NOTIFICATIONS_HISTORY_TYPE ||
    message.type === NOTIFICATIONS_SUMMARY_TYPE
  ) {
    // Exactly { type }.
    return isValidNotificationsReadMessage(message);
  }
  if (message.type === NOTIFICATIONS_SET_TYPE) {
    // Exactly { type, value, expected_fingerprint }: every rule of its
    // template's shape, at most 1 MiB.
    return isValidNotificationsSetMessage(message);
  }
  if (message.type === NOTIFICATIONS_TEST_TYPE) {
    // Exactly { type, recipient }: one person or companion app device.
    return isValidNotificationsTestMessage(message);
  }
  if (isDeviceMessageType(message.type)) {
    // Exactly the documented shape of each device command: a 32-character
    // device id, a flat state record, a Casa UI route, one line of text.
    return isValidDeviceMessage(message);
  }
  if (isMusicMessageType(message.type)) {
    // Exactly the documented shape of each library command: known kinds,
    // pages of at most 50, Music Assistant URIs, a media_player entity.
    return isValidMusicMessage(message);
  }
  if (message.type === 'frontend/set_user_data') {
    // Casa UI's own key: exactly { type, key, value } with value exactly
    // { hide_sidebar: boolean }, the account's sidebar choice.
    if (message.key === CASA_UI_SHELL_USER_DATA_KEY) {
      return hasOnlyKeys(message, ['type', 'key', 'value']) && isCasaUiShellUserData(message.value);
    }
    // Otherwise only the `core` object, only in a shape that keeps
    // `default_panel` to a panel url_path. Every other user-data key —
    // `theme`, `sidebar`, `language` — stays unreachable from this app.
    return (
      message.key === HA_FRONTEND_CORE_USER_DATA_KEY &&
      isHaFrontendCoreUserData(message.value)
    );
  }
  return true;
}

function toObjectMap(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) {
    return null;
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_BRIDGE_STATES) {
    return null;
  }
  const safeEntries = entries.filter(
    ([entityId, state]) => HA_ENTITY_ID_PATTERN.test(entityId) && isRecord(state),
  );
  return Object.fromEntries(safeEntries);
}

function parseAreaRegistryPayload(payload: unknown): HaArea[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => {
      const areaId = typeof entry.area_id === 'string' ? entry.area_id.trim() : '';
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const aliases = Array.isArray(entry.aliases)
        ? entry.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined;
      const floorId = typeof entry.floor_id === 'string' && entry.floor_id.trim().length > 0 ? entry.floor_id : null;
      const humidityEntityId =
        typeof entry.humidity_entity_id === 'string' && entry.humidity_entity_id.trim().length > 0
          ? entry.humidity_entity_id
          : null;
      const icon = typeof entry.icon === 'string' && entry.icon.trim().length > 0 ? entry.icon : null;
      const picture = typeof entry.picture === 'string' && entry.picture.trim().length > 0 ? entry.picture : undefined;
      const temperatureEntityId =
        typeof entry.temperature_entity_id === 'string' && entry.temperature_entity_id.trim().length > 0
          ? entry.temperature_entity_id
          : null;
      if (!areaId || !name) {
        return null;
      }
      const area: HaArea = { area_id: areaId, name };
      if (aliases && aliases.length > 0) {
        area.aliases = aliases;
      }
      area.floor_id = floorId;
      area.humidity_entity_id = humidityEntityId;
      area.icon = icon;
      if (picture) {
        area.picture = picture;
      }
      area.temperature_entity_id = temperatureEntityId;
      return area;
    })
    .filter((entry): entry is HaArea => entry !== null);
}

// The parent did not answer in time. For a service call this does not mean
// Home Assistant refused it: the call is on its way and slow devices answer
// late, so callService treats it as sent and lets the state confirm it.
export class BridgeRequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BridgeRequestTimeoutError';
  }
}

function createRequestId(prefix: string) {
  const random = Math.random().toString(36).slice(2);
  return `${prefix}-${Date.now()}-${random}`;
}

export function useHaPanelBridgeConnection() {
  const { t } = useI18n();
  // Messages are translated through a ref: the catalogs load after the first
  // paint, and a new `t` must not rebuild the bridge's callbacks or reject the
  // requests in flight.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [status, setStatus] = useState<HaConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  // Home Assistant's states go to the store, never to React state: a change
  // reaches the components that show that entity and nothing else.
  const [store] = useState(createHaEntityStore);
  const [haAreas, setHaAreas] = useState<HaArea[]>([]);
  const [isManagedByParent, setIsManagedByParent] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [bridgeProtocolVersion, setBridgeProtocolVersion] = useState<number | null>(null);
  const [bridgeCapabilities, setBridgeCapabilities] = useState<string[]>([]);
  const [locale, setLocale] = useState<string | null>(null);
  const hassUrlRef = useRef<string>(typeof window !== 'undefined' ? window.location.origin : '');
  const pendingRequestsRef = useRef<Map<string, PendingRequestRecord>>(new Map());
  const lastBridgeMessageAtRef = useRef(Date.now());
  // Read by the request gate: a command queued behind a render must see the
  // status as it is now, not as it was when the callback was created.
  const statusRef = useRef<HaConnectionStatus>('disconnected');
  statusRef.current = status;
  const capabilitiesRef = useRef<string[]>([]);
  capabilitiesRef.current = bridgeCapabilities;
  const registryListenersRef = useRef<Set<(kind: HaRegistryKind) => void>>(new Set());

  const isInIframe = useMemo(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.parent !== window;
  }, []);

  const postToParent = useCallback((payload: Record<string, unknown>) => {
    if (typeof window === 'undefined') {
      return false;
    }
    if (window.parent === window) {
      return false;
    }
    window.parent.postMessage(payload, window.location.origin);
    return true;
  }, []);

  const rejectPendingRequest = useCallback((requestId: string, reason: Error) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.reject(reason);
  }, []);

  const resolvePendingRequest = useCallback((requestId: string, payload: unknown) => {
    const pending = pendingRequestsRef.current.get(requestId);
    if (!pending) {
      return;
    }
    pendingRequestsRef.current.delete(requestId);
    globalThis.clearTimeout(pending.timeoutId);
    pending.resolve(payload);
  }, []);

  const sendRequest = useCallback(
    <TResponse = unknown,>(
      type: 'ha-panel-call-service' | 'ha-panel-call-api' | 'ha-panel-call-rest',
      payload: Record<string, unknown>,
    ) => {
      if (!isInIframe || !isManagedByParent || isPaused || statusRef.current !== 'connected') {
        return Promise.reject(new Error(tRef.current('platform.bridge.unavailable')));
      }
      const validPayload = type === 'ha-panel-call-service'
        ? validatePanelServiceRequest(payload.domain, payload.service, payload.serviceData)
        : type === 'ha-panel-call-rest'
          ? validatePanelRestRequest(payload.method, payload.path, payload.data)
          : validatePanelApiMessage(payload.message);
      if (!validPayload) {
        return Promise.reject(new Error(tRef.current('platform.bridge.requestRejected')));
      }

      const requestId = createRequestId(type);
      return new Promise<TResponse>((resolve, reject) => {
        const timeoutId = globalThis.setTimeout(() => {
          rejectPendingRequest(requestId, new BridgeRequestTimeoutError(tRef.current('platform.bridge.requestTimeout')));
        }, REQUEST_TIMEOUT_MS);
        pendingRequestsRef.current.set(requestId, {
          resolve: (value) => resolve(value as TResponse),
          reject,
          timeoutId,
        });

        const posted = postToParent({
          type,
          requestId,
          ...payload,
        });
        if (!posted) {
          rejectPendingRequest(requestId, new Error(tRef.current('platform.bridge.postFailed')));
        }
      });
    },
    [isInIframe, isManagedByParent, isPaused, postToParent, rejectPendingRequest],
  );

  const applySnapshot = useCallback((payload: HaPanelSnapshotPayload) => {
    const urlCandidate = typeof payload.hassUrl === 'string' ? normalizeHassUrl(payload.hassUrl) : '';
    if (urlCandidate) {
      hassUrlRef.current = urlCandidate;
    }

    const stateMap = toObjectMap(payload.states);
    if (stateMap) {
      // Every entity is mapped again, and the store keeps the object of each
      // one that did not change, so a resync wakes nothing up for them.
      store.replace(
        mapHassEntitiesToMock(stateMap as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot()),
      );
    }

    if (payload.areas !== undefined) {
      setHaAreas(parseAreaRegistryPayload(payload.areas));
    }
  }, [store]);

  const applyStateChanged = useCallback((payload: HaPanelStateChangedPayload) => {
    const entityId = typeof payload.entityId === 'string' ? payload.entityId.trim() : '';
    if (!HA_ENTITY_ID_PATTERN.test(entityId)) {
      return;
    }

    if (payload.state === null || payload.state === undefined) {
      store.patch({}, [entityId]);
      return;
    }

    if (!isRecord(payload.state)) {
      return;
    }

    store.patch(
      mapHassEntitiesToMock(
        { [entityId]: payload.state } as unknown as HassEntities,
        hassUrlRef.current,
        store.getRawSnapshot(),
      ),
    );
  }, [store]);

  // A batch of changes becomes one store update, so its subscribers render
  // once per burst of Home Assistant events instead of once per entity.
  const applyStatesChanged = useCallback((payload: HaPanelStatesChangedPayload) => {
    if (!Array.isArray(payload.changes)) {
      return;
    }
    const updated: Record<string, unknown> = {};
    const removed: string[] = [];
    for (const change of payload.changes.slice(0, MAX_BRIDGE_STATES)) {
      if (!isRecord(change)) continue;
      const entityId = typeof change.entityId === 'string' ? change.entityId.trim() : '';
      if (!HA_ENTITY_ID_PATTERN.test(entityId)) continue;
      if (change.state === null || change.state === undefined) {
        removed.push(entityId);
      } else if (isRecord(change.state)) {
        updated[entityId] = change.state;
      }
    }
    if (removed.length === 0 && Object.keys(updated).length === 0) {
      return;
    }
    const mapped = Object.keys(updated).length > 0
      ? mapHassEntitiesToMock(updated as unknown as HassEntities, hassUrlRef.current, store.getRawSnapshot())
      : {};
    store.patch(mapped, removed);
  }, [store]);

  // Asks the parent to forward registry changes (protocol 7). The parent
  // subscribes once per Home Assistant connection, so asking again after a
  // resync is harmless and covers a reloaded panel.
  const requestRegistryEvents = useCallback(() => {
    if (registryListenersRef.current.size === 0) return;
    if (!capabilitiesRef.current.includes('registry_events')) return;
    postToParent({ type: 'ha-panel-subscribe-registry-events' });
  }, [postToParent]);

  const subscribeRegistryEvents = useCallback(
    (listener: (kind: HaRegistryKind) => void) => {
      registryListenersRef.current.add(listener);
      if (statusRef.current === 'connected') requestRegistryEvents();
      return () => {
        registryListenersRef.current.delete(listener);
      };
    },
    [requestRegistryEvents],
  );

  // Home Assistant's own connection, as the parent reports it (protocol 6).
  // While it is down the dashboard says so and refuses commands, instead of
  // sending calls the frontend would queue and run minutes later.
  const applyHaConnection = useCallback(
    (connected: unknown, reportedBy: string) => {
      if (connected === false) {
        if (statusRef.current !== 'reconnecting') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'home-assistant-reported-disconnected',
            reportedBy,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('reconnecting');
        setError(tRef.current('platform.bridge.haReconnecting'));
        return false;
      }
      return true;
    },
    [],
  );

  useEffect(() => {
    if (!isInIframe || typeof window === 'undefined') {
      return;
    }

    if (!isManagedByParent) {
      setStatus('connecting');
      postToParent({ type: 'ha-panel-ready' });
      postToParent({ type: 'ha-panel-request-sync' });
    }

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent) {
        return;
      }
      if (event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data)) {
        return;
      }

      const payload = event.data as HaPanelPayloadBase;
      lastBridgeMessageAtRef.current = Date.now();

      if (payload.type === 'ha-panel-context') {
        const contextPayload = payload as HaPanelContextPayload;
        const urlCandidate =
          typeof contextPayload.hassUrl === 'string'
            ? normalizeHassUrl(contextPayload.hassUrl)
            : '';
        if (urlCandidate) {
          hassUrlRef.current = urlCandidate;
        }
        setBridgeProtocolVersion(
          Number.isSafeInteger(contextPayload.bridgeProtocolVersion) && Number(contextPayload.bridgeProtocolVersion) > 0
            ? Number(contextPayload.bridgeProtocolVersion)
            : null,
        );
        capabilitiesRef.current = parsePanelBridgeCapabilities(contextPayload.capabilities);
        setBridgeCapabilities(capabilitiesRef.current);
        setLocale(parsePanelLocale(contextPayload.locale));
        setIsManagedByParent(true);
        if (isPaused) {
          return;
        }
        if (!applyHaConnection(contextPayload.connected, 'context')) {
          return;
        }
        // A context message comes with every Home Assistant update; it never
        // demotes a working connection, only starts one.
        setStatus((current) => (current === 'connected' ? current : 'connecting'));
        if (statusRef.current !== 'connected') {
          postToParent({ type: 'ha-panel-request-sync' });
        }
        setError(null);
        return;
      }

      if (payload.type === 'ha-panel-pong') {
        if (isPaused) {
          return;
        }
        if (applyHaConnection((payload as { connected?: unknown }).connected, 'pong') && statusRef.current !== 'connected') {
          // Back from a Home Assistant outage: resynchronize everything.
          postToParent({ type: 'ha-panel-request-sync' });
        }
        return;
      }

      if (payload.type === 'ha-panel-areas') {
        if (!isPaused) {
          setHaAreas(parseAreaRegistryPayload((payload as { areas?: unknown }).areas));
        }
        return;
      }

      if (payload.type === 'ha-panel-registry-updated') {
        if (isPaused) {
          return;
        }
        const kinds = parsePanelRegistryEventKinds((payload as HaPanelRegistryUpdatedPayload).eventTypes);
        kinds.forEach((kind) => registryListenersRef.current.forEach((listener) => listener(kind)));
        return;
      }

      if (payload.type === 'ha-panel-states-changed') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        applyStatesChanged(payload as HaPanelStatesChangedPayload);
        return;
      }

      if (payload.type === 'ha-panel-snapshot') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        const snapshotPayload = payload as HaPanelSnapshotPayload;
        setBridgeProtocolVersion(
          Number.isSafeInteger(snapshotPayload.bridgeProtocolVersion) && Number(snapshotPayload.bridgeProtocolVersion) > 0
            ? Number(snapshotPayload.bridgeProtocolVersion)
            : null,
        );
        capabilitiesRef.current = parsePanelBridgeCapabilities(snapshotPayload.capabilities);
        setBridgeCapabilities(capabilitiesRef.current);
        setLocale(parsePanelLocale(snapshotPayload.locale));
        applySnapshot(snapshotPayload);
        if (applyHaConnection(snapshotPayload.connected, 'snapshot')) {
          if (statusRef.current === 'reconnecting' || statusRef.current === 'offline') {
            console.info('[CasaUI:connection]', {
              source: 'panel-bridge',
              event: 'connected',
              reason: 'snapshot-restored',
              previousStatus: statusRef.current,
              at: new Date().toISOString(),
            });
          }
          setStatus('connected');
          setError(null);
          requestRegistryEvents();
        }
        return;
      }

      if (payload.type === 'ha-panel-state-changed') {
        if (isPaused) {
          return;
        }
        setIsManagedByParent(true);
        applyStateChanged(payload as HaPanelStateChangedPayload);
        setStatus('connected');
        setError(null);
        return;
      }

      if (payload.type === 'ha-panel-call-service-result') {
        const resultPayload = payload as HaPanelCallServiceResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        const ok = resultPayload.ok === true;
        if (ok) {
          resolvePendingRequest(requestId, true);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
        return;
      }

      if (payload.type === 'ha-panel-call-api-result') {
        const resultPayload = payload as HaPanelCallApiResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        const ok = resultPayload.ok === true;
        if (ok) {
          resolvePendingRequest(requestId, resultPayload.result);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
        return;
      }

      if (payload.type === 'ha-panel-call-rest-result') {
        const resultPayload = payload as HaPanelCallRestResultPayload;
        const requestId = resultPayload.requestId;
        if (!isValidPanelRequestId(requestId) || !pendingRequestsRef.current.has(requestId)) {
          return;
        }
        if (resultPayload.ok === true) {
          resolvePendingRequest(requestId, resultPayload.result ?? null);
        } else {
          const message =
            typeof resultPayload.error === 'string' && resultPayload.error.trim().length > 0
              ? resultPayload.error
              : tRef.current('platform.connection.requestFailed');
          rejectPendingRequest(requestId, new Error(message));
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [
    applyHaConnection,
    applySnapshot,
    applyStateChanged,
    applyStatesChanged,
    isInIframe,
    isManagedByParent,
    isPaused,
    postToParent,
    rejectPendingRequest,
    requestRegistryEvents,
    resolvePendingRequest,
    t,
  ]);

  useEffect(() => {
    if (!isInIframe || !isManagedByParent || isPaused || typeof window === 'undefined') {
      return;
    }
    const ping = () => {
      // Parents from protocol 6 answer a ping with a small pong; older ones
      // only know the full resynchronization.
      postToParent({
        type: capabilitiesRef.current.includes('heartbeat_ping') ? 'ha-panel-ping' : 'ha-panel-request-sync',
      });
    };
    const checkBridge = () => {
      // A hidden page gets its timers throttled to once a minute, which would
      // read as a lost bridge; it is judged again when it is shown.
      if (document.visibilityState === 'hidden') {
        return;
      }
      const elapsed = Date.now() - lastBridgeMessageAtRef.current;
      const heartbeatStatus = resolvePanelBridgeHeartbeatStatus(elapsed);
      if (heartbeatStatus === 'offline') {
        if (statusRef.current !== 'offline') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'bridge-heartbeat-timeout',
            elapsedMs: elapsed,
            nextStatus: heartbeatStatus,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('offline');
        setError(tRef.current('platform.bridge.offline'));
      } else if (heartbeatStatus === 'reconnecting') {
        if (statusRef.current !== 'reconnecting') {
          console.info('[CasaUI:connection]', {
            source: 'panel-bridge',
            event: 'disconnected',
            reason: 'bridge-heartbeat-timeout',
            elapsedMs: elapsed,
            nextStatus: heartbeatStatus,
            previousStatus: statusRef.current,
            at: new Date().toISOString(),
          });
        }
        setStatus('reconnecting');
        setError(tRef.current('platform.bridge.reconnecting'));
      }
      ping();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Whatever happened while hidden, start from a fresh full picture.
      lastBridgeMessageAtRef.current = Date.now();
      postToParent({ type: 'ha-panel-request-sync' });
    };
    const intervalId = window.setInterval(checkBridge, BRIDGE_HEARTBEAT_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isInIframe, isManagedByParent, isPaused, postToParent]);

  useEffect(() => {
    // The ref holds the same Map for the life of the hook (never reassigned).
    const pendingRequests = pendingRequestsRef.current;
    return () => {
      pendingRequests.forEach((pending, requestId) => {
        pendingRequests.delete(requestId);
        globalThis.clearTimeout(pending.timeoutId);
        pending.reject(new Error(tRef.current('platform.bridge.closed')));
      });
    };
  }, []);

  const connect = useCallback(async () => {
    if (!isInIframe || !isManagedByParent) {
      setStatus('error');
      setError(tRef.current('platform.bridge.notInPage'));
      // Inside a frame the page around it may only not have answered yet. It
      // is asked again, as on the first load; its answer replaces this error.
      if (isInIframe) {
        postToParent({ type: 'ha-panel-ready' });
        postToParent({ type: 'ha-panel-request-sync' });
      }
      return;
    }
    setIsPaused(false);
    setStatus('connecting');
    setError(null);
    lastBridgeMessageAtRef.current = Date.now();
    postToParent({ type: 'ha-panel-request-sync' });
  }, [isInIframe, isManagedByParent, postToParent]);

  const disconnect = useCallback(() => {
    setIsPaused(true);
    setStatus('disconnected_by_user');
    setError(null);
    store.clear();
    setHaAreas([]);
    setBridgeProtocolVersion(null);
    setBridgeCapabilities([]);
    setLocale(null);
  }, [store]);

  const callService = useCallback(
    async (domain: string, service: string, serviceData: Record<string, unknown>) => {
      if (!validatePanelServiceRequest(domain, service, serviceData)) {
        setError(tRef.current('platform.bridge.serviceRequestInvalid'));
        return false;
      }
      try {
        await sendRequest<boolean>('ha-panel-call-service', {
          domain,
          service,
          serviceData,
        });
        setError(null);
        return true;
      } catch (requestError) {
        if (requestError instanceof BridgeRequestTimeoutError) {
          // Sent, not yet answered: the device state will confirm or not.
          return true;
        }
        setError(requestError instanceof Error ? requestError.message : tRef.current('platform.connection.requestFailed'));
        return false;
      }
    },
    [sendRequest],
  );

  const callApi = useCallback(
    async <TResponse = unknown,>(
      message: Record<string, unknown>,
      options?: { reportError?: boolean; throwOnError?: boolean },
    ) => {
      if (!validatePanelApiMessage(message)) {
        const validationError = new Error(tRef.current('platform.bridge.apiTypeNotAllowed'));
        if (options?.reportError !== false) {
          setError(validationError.message);
        }
        if (options?.throwOnError) {
          throw validationError;
        }
        return null;
      }
      try {
        const response = await sendRequest<TResponse>('ha-panel-call-api', { message });
        if (options?.reportError !== false) {
          setError(null);
        }
        return response;
      } catch (requestError) {
        if (options?.reportError !== false) {
          setError(requestError instanceof Error ? requestError.message : tRef.current('platform.connection.requestFailed'));
        }
        if (options?.throwOnError) {
          throw requestError;
        }
        return null;
      }
    },
    [sendRequest],
  );

  const callRest = useCallback(
    async <TResponse = unknown,>(method: HaRestMethod, path: string, data?: Record<string, unknown>) => {
      // The parent advertises this channel only from bridge protocol 3 onward.
      // Without it the request would simply never be answered, so it is refused
      // here with a reason the workspace can show.
      if (!bridgeCapabilities.includes('automation_config')) {
        throw new Error(tRef.current('platform.bridge.restChannelMissing'));
      }
      if (!validatePanelRestRequest(method, path, data)) {
        throw new Error(tRef.current('platform.bridge.restRequestNotAllowed'));
      }
      const payload: Record<string, unknown> = { method, path };
      if (method === 'POST') {
        payload.data = data;
      }
      return sendRequest<TResponse>('ha-panel-call-rest', payload);
    },
    [bridgeCapabilities, sendRequest],
  );

  // Client error reports travel over the bridge while it is up.
  useClientLogTransport({
    source: 'bridge',
    status,
    enabled: isInIframe && isManagedByParent && !isPaused,
    callApi,
  });

  // What this connection can do, in the words every connection uses.
  const capabilities = useMemo(() => panelTransportCapabilities(bridgeCapabilities), [bridgeCapabilities]);

  return {
    kind: 'panel' as const,
    capabilities,
    isManagedByParent,
    bridgeProtocolVersion,
    bridgeCapabilities,
    locale,
    supportsSharedConfiguration: bridgeCapabilities.includes('shared_configuration'),
    supportsAppConfigurations: bridgeCapabilities.includes('app_configurations'),
    supportsAutomationConfig: bridgeCapabilities.includes('automation_config'),
    supportsWebrtcSigning: bridgeCapabilities.includes('webrtc_signing'),
    supportsRadioStream: bridgeCapabilities.includes('radio_stream'),
    // Parents from protocol 7 forward Home Assistant's registry events.
    supportsRegistryEvents: bridgeCapabilities.includes('registry_events'),
    subscribeRegistryEvents,
    hassUrl: hassUrlRef.current,
    status,
    error,
    store,
    haAreas,
    connect,
    disconnect,
    callService,
    callApi,
    callRest,
  };
}

export default useHaPanelBridgeConnection;
