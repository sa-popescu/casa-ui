import { PUSH_MESSAGE_TYPES, isPushMessageType, isValidPushMessage } from './webPushProtocol';
import { parseSharedHouseConfiguration } from './dashboardConfigurationRepository';
import { CASA_UI_PREFERENCES_USER_DATA_KEY, isAccountPreferences } from './accountPreferences';
import { parseDashboardRevisionHistory } from './dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  parseDashboardResetMarker,
} from './dashboardReset';
import { parseSharedAppConfigurationsDocument } from './haAppConfigurationsRepository';
import {
  CASA_UI_SHELL_USER_DATA_KEY,
  HA_FRONTEND_CORE_USER_DATA_KEY,
  isCasaUiShellUserData,
  isHaFrontendCoreUserData,
} from './haShellPreferences';
import {
  SHARED_DOCUMENT_GET_TYPE,
  SHARED_DOCUMENT_MAX_CHARS,
  SHARED_DOCUMENT_SET_TYPE,
  isSharedDocumentFingerprint,
  isSharedDocumentId,
  type SharedDocumentId,
} from './haSharedDocuments';
import {
  CLIENT_LOG_LIST_TYPE,
  CLIENT_LOG_REPORT_TYPE,
  isValidClientLogListMessage,
  isValidClientLogReportMessage,
} from './clientLogProtocol';
import {
  ENERGY_STATISTICS_MESSAGE_TYPES,
  isValidEnergyStatisticsMessage,
} from './energyStatisticsProtocol';
import {
  HOUSE_MODES_ACTIVATE_TYPE,
  HOUSE_MODES_GET_TYPE,
  HOUSE_MODES_SET_TYPE,
  isValidHouseModesActivateMessage,
  isValidHouseModesGetMessage,
  isValidHouseModesSetMessage,
} from './houseModes';
import {
  NOTIFICATIONS_ACT_TYPE,
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_ITEM_TYPE,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  NOTIFICATIONS_TEST_TYPE,
  isValidNotificationItemMessage,
  isValidNotificationsReadMessage,
  isValidNotificationsSetMessage,
  isValidNotificationsTestMessage,
} from './notificationRulesProtocol';
import { DEVICE_MESSAGE_TYPES, isDeviceMessageType, isValidDeviceMessage } from './deviceProtocol';
import { MUSIC_MESSAGE_TYPES, isMusicMessageType, isValidMusicMessage } from './musicProtocol';
import { LAST_REPORTED_TYPE, isValidLastReportedMessage } from './entityReports';
import { CONSUMABLE_MESSAGE_TYPES, isConsumableMessageType, isValidConsumableMessage } from './consumablesProtocol';
import { HA_ADMIN_MESSAGE_TYPES, isHaAdminMessageType, isValidHaAdminMessage } from './haAdminProtocol';
import { DIGI_MESSAGE_TYPES, isDigiMessageType, isValidDigiMessage } from './digiProtocol';
import { VEHICLES_MESSAGE_TYPES, isValidVehiclesMessage, isVehiclesMessageType } from './vehiclesProtocol';
import { EBLOC_MESSAGE_TYPES, isEblocMessageType, isValidEblocMessage } from './eblocProtocol';
import { CALENDAR_MESSAGE_TYPES, isCalendarMessageType, isValidCalendarMessage } from './calendarProtocol';
import { HA_COLLECTION_MESSAGE_TYPES, isHaCollectionMessageType, isValidHaCollectionMessage } from './haCollectionsProtocol';
import { isRecord } from '../utils/values';

import {
  BRIDGE_OFFLINE_AFTER_MS,
  BRIDGE_RECONNECTING_AFTER_MS,
  HA_NAME_PATTERN,
  HA_PANEL_RADIO_STREAM_PATH,
  HA_PANEL_WEBRTC_SIGNALING_PATH,
  REQUEST_ID_PATTERN,
  type HaRestMethod,
} from './panelBridgePayloads';
/**
 * What the app may ask Home Assistant for: the list of websocket message
 * types, the REST paths and the service calls that pass, and the checks on
 * each message's shape. The panel script in docs/home-assistant-panel-bridge.md
 * keeps the same list (panelBridgeAllowList.test.ts), and the direct
 * transport passes everything through these checks too.
 */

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
  // Removing an entity no integration provides any more, from a device's
  // page; exactly { type, entity_id } (see validatePanelApiMessage).
  'config/entity_registry/remove',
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
  // When an appliance's consumable was replaced: anyone who may control the
  // house says so, administrators forget one (see consumablesProtocol.ts).
  ...CONSUMABLE_MESSAGE_TYPES,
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
  // A notification's own page and its buttons: the people it was sent to.
  NOTIFICATIONS_ITEM_TYPE,
  NOTIFICATIONS_ACT_TYPE,
  // This browser's subscription to Casa UI's own notifications (the
  // installed app): any signed-in user, for their own (webPushProtocol.ts).
  ...PUSH_MESSAGE_TYPES,
  // The Music Assistant library: any user browses, searches, plays (an album
  // or playlist also from one of its tracks), reads or skips a player's queue
  // and marks podcast episodes played (see validatePanelApiMessage and
  // musicProtocol.ts).
  ...MUSIC_MESSAGE_TYPES,
  // Browsers that opted in as devices: any user registers this one, waits
  // for its commands and sends the others a reload, a page or a message
  // (see validatePanelApiMessage and deviceProtocol.ts).
  ...DEVICE_MESSAGE_TYPES,
  // Home Assistant's own settings for administrators: the integrations, the
  // repairs, the bell, the log and the backups (see validatePanelApiMessage
  // and haAdminProtocol.ts).
  ...HA_ADMIN_MESSAGE_TYPES,
  // The e-bloc.ro apartments, for administrators: listed, added, given a new
  // password, removed (see validatePanelApiMessage and eblocProtocol.ts).
  ...EBLOC_MESSAGE_TYPES,
  // The DIGI accounts, for administrators: listed, signed in step by step
  // (password, the code DIGI sends, the address), removed (see
  // validatePanelApiMessage and digiProtocol.ts).
  ...DIGI_MESSAGE_TYPES,
  // The cars and their papers' dates, for administrators: listed, saved,
  // removed (see validatePanelApiMessage and vehiclesProtocol.ts).
  ...VEHICLES_MESSAGE_TYPES,
  // The calendars' events with their ids, and adding, changing, deleting one
  // (see validatePanelApiMessage and calendarProtocol.ts).
  ...CALENDAR_MESSAGE_TYPES,
  // Home Assistant's own commands for the helpers, zones, people and general
  // settings; it answers the writes to administrators only (see
  // validatePanelApiMessage and haCollectionsProtocol.ts).
  ...HA_COLLECTION_MESSAGE_TYPES,
]);

// The shape each shared document must have to be written, like the parent's
// SHARED_DOCUMENTS in the bridge doc.
export const HA_PANEL_SHARED_DOCUMENT_PARSERS: Record<SharedDocumentId, (value: unknown) => boolean> = {
  shared_house: (value) => parseSharedHouseConfiguration(value) !== null,
  dashboard_revisions: (value) =>
    isRecord(value) &&
    Array.isArray(value.entries) &&
    value.entries.length <= 4 &&
    parseDashboardRevisionHistory(value) !== null,
  app_configurations: (value) => parseSharedAppConfigurationsDocument(value) !== null,
};

const ENTITY_ID_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+$/;

function isEntityId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && ENTITY_ID_PATTERN.test(value);
}

export function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

export function isValidSharedDocumentWrite(message: Record<string, unknown>) {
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
export const HA_PANEL_LIBRARY_RADIO_URI = /^library:\/\/radio\/\d{1,9}$/;
// A TV relay session id, sent back to renew it. Mirrors TV_SESSION_ID in the bridge doc.
export const HA_PANEL_TV_SESSION_ID = /^[A-Za-z0-9_-]{43}$/;

// The REST channel mirrors the allow-list in docs/home-assistant-panel-bridge.md.
// Automation CRUD has no websocket command in Home Assistant: the only writer is
// the EditIdBasedConfigView registered by components/config/automation.py. This
// is the one route family that reaches it, and nothing else may pass.
export const HA_PANEL_AUTOMATION_CONFIG_PREFIX = 'config/automation/config/';
export const HA_PANEL_REST_MAX_PAYLOAD_CHARS = 65_536;
export const HA_PANEL_REST_METHODS = new Set<HaRestMethod>(['GET', 'POST', 'DELETE']);
// No "/", "." or "%" in the id, so no sibling config/* endpoint and no traversal
// can be expressed through it.
export const HA_PANEL_REST_CONFIG_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const HA_PANEL_REST_MAX_PATH_LENGTH = 200;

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
  if (message.type === 'config/entity_registry/remove') {
    return hasOnlyKeys(message, ['type', 'entity_id']) && isEntityId(message.entity_id);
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
    if (message.key === CASA_UI_PREFERENCES_USER_DATA_KEY) return hasOnlyKeys(message, ['type', 'key']);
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
  if (isConsumableMessageType(message.type)) {
    // Exactly { type, device_id, consumable_id } with an optional time or
    // undo to say it was replaced, or the three alone to forget it.
    return isValidConsumableMessage(message);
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
  if (message.type === NOTIFICATIONS_ITEM_TYPE || message.type === NOTIFICATIONS_ACT_TYPE) {
    // Exactly { type, notification_id } (16 hex) or { type, action_id } (a Casa UI button).
    return isValidNotificationItemMessage(message);
  }
  if (isPushMessageType(message.type)) {
    // Exactly { type, endpoint? }, { type, endpoint } or { type, endpoint, p256dh, auth, label? }.
    return isValidPushMessage(message);
  }
  if (isDeviceMessageType(message.type)) {
    // Exactly the documented shape of each device command: a 32-character
    // device id, a flat state record, a Casa UI route, one line of text.
    return isValidDeviceMessage(message);
  }
  if (isCalendarMessageType(message.type)) {
    // Exactly the documented shape of each command: calendar entity ids, an
    // event's uid and its fields within their limits.
    return isValidCalendarMessage(message);
  }
  if (isEblocMessageType(message.type)) {
    // Exactly the documented shape of each command: an e-mail address and a
    // password within their limits, an apartment key, a subentry id.
    return isValidEblocMessage(message);
  }
  if (isDigiMessageType(message.type)) {
    // Exactly the documented shape of each command: an e-mail address and a
    // password within their limits, a sign-in id, a code, a choice's place.
    return isValidDigiMessage(message);
  }
  if (isVehiclesMessageType(message.type)) {
    // Exactly the documented shape of each command: a car's name, plate and
    // VIN within their limits, its papers' dates, a car's id.
    return isValidVehiclesMessage(message);
  }
  if (isHaCollectionMessageType(message.type)) {
    // Exactly the documented shape of each command, with only the fields
    // each kind of helper, a zone, a person or the general settings take.
    return isValidHaCollectionMessage(message);
  }
  if (isHaAdminMessageType(message.type)) {
    // Exactly the documented shape of each command: an entry id and one of
    // four actions, a language, a repair, a notification, a backup id.
    return isValidHaAdminMessage(message);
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
    // The account's look: exactly the shape accountPreferences.ts stores.
    if (message.key === CASA_UI_PREFERENCES_USER_DATA_KEY) {
      return hasOnlyKeys(message, ['type', 'key', 'value']) && isAccountPreferences(message.value);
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
