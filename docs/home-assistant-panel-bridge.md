# Home Assistant Panel Bridge (Iframe)

If you install the dashboard as `panel_custom` in Home Assistant, you can avoid tokens/OAuth inside the iframe and directly use the already authenticated HA session of the parent.

The `name` value in `configuration.yaml` must be exactly `ha-dashboard-builder-panel`, because it has to match the name registered through `customElements.define`.

## Updated panel JS

```js
const PANEL_BRIDGE_PROTOCOL_VERSION = 7;
const PANEL_BRIDGE_CAPABILITIES = Object.freeze([
  "shared_configuration",
  "app_configurations",
  "revision_history",
  "dashboard_reset_marker",
  "automation_config",
  "webrtc_signing",
  "panel_route",
  "radio_stream",
  "ha_connection",
  "batched_states",
  "heartbeat_ping",
  "live_areas",
  "shared_documents",
  "registry_events",
]);
// State changes are gathered this long and sent as one message, so a burst
// of events re-renders the dashboard once instead of once per entity.
const STATE_BATCH_MS = 200;
// The only Home Assistant events the app may hear about, and only their type:
// it reads the registry again through ALLOWED_WS_TYPES when one changes.
const REGISTRY_EVENT_TYPES = Object.freeze([
  "area_registry_updated",
  "device_registry_updated",
  "entity_registry_updated",
  "floor_registry_updated",
  "label_registry_updated",
]);
// Home Assistant sends one event per changed row; they are forwarded together.
const REGISTRY_EVENT_BATCH_MS = 500;
// Home Assistant's own commands for the helpers, zones, people and general
// settings (Settings › Home Assistant). Home Assistant answers the writes to
// administrators only; these pass only with the fields each kind takes, of the
// right type (the same table as src/services/haCollectionsProtocol.ts).
const HA_COLLECTIONS = {
  input_boolean: { required: ["name"], fields: { name: "name", icon: "icon", initial: "bool" } },
  input_button: { required: ["name"], fields: { name: "name", icon: "icon" } },
  input_number: { required: ["name", "min", "max"], fields: { name: "name", icon: "icon", min: "number", max: "number", step: "number", initial: "number", unit_of_measurement: "text", mode: "numberMode" } },
  input_select: { required: ["name", "options"], fields: { name: "name", icon: "icon", options: "options", initial: "text" } },
  input_text: { required: ["name"], fields: { name: "name", icon: "icon", min: "int", max: "int", initial: "text", pattern: "text", unit_of_measurement: "text", mode: "textMode" } },
  input_datetime: { required: ["name"], fields: { name: "name", icon: "icon", has_date: "bool", has_time: "bool", initial: "text" } },
  counter: { required: ["name"], fields: { name: "name", icon: "icon", initial: "int", minimum: "intOrNull", maximum: "intOrNull", step: "int", restore: "bool" } },
  timer: { required: ["name"], fields: { name: "name", icon: "icon", duration: "duration", restore: "bool" } },
  zone: { required: ["name", "latitude", "longitude"], fields: { name: "name", icon: "icon", latitude: "latitude", longitude: "longitude", radius: "number", passive: "bool" } },
  person: { required: ["name"], fields: { name: "name", user_id: "userId", device_trackers: "trackers", picture: "picture" } },
};
const HA_COLLECTION_WS_TYPES = [
  ...Object.keys(HA_COLLECTIONS).flatMap((collection) => ["list", "create", "update", "delete"].map((verb) => `${collection}/${verb}`)),
  "get_config", "config/core/update",
];
const haText = (value, required = false) => typeof value === "string" && value.length <= 255 &&
  (!required || value.trim().length > 0) && !/[\u0000-\u001f\u007f]/.test(value);
const haNumberIn = (value, min, max) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const HA_FIELD_CHECKS = {
  name: (value) => haText(value, true),
  text: (value) => haText(value),
  icon: (value) => typeof value === "string" && /^[a-z0-9_-]{1,32}:[a-z0-9-]{1,64}$/.test(value),
  number: (value) => haNumberIn(value, -1e12, 1e12),
  int: (value) => Number.isInteger(value) && Math.abs(value) <= 1e12,
  intOrNull: (value) => value === null || (Number.isInteger(value) && Math.abs(value) <= 1e12),
  bool: (value) => typeof value === "boolean",
  options: (value) => Array.isArray(value) && value.length >= 1 && value.length <= 100 &&
    value.every((option) => haText(option, true)) && new Set(value).size === value.length,
  numberMode: (value) => value === "box" || value === "slider",
  textMode: (value) => value === "text" || value === "password",
  duration: (value) => typeof value === "string" && /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value),
  latitude: (value) => haNumberIn(value, -90, 90),
  longitude: (value) => haNumberIn(value, -180, 180),
  trackers: (value) => Array.isArray(value) && value.length <= 20 && new Set(value).size === value.length &&
    value.every((tracker) => typeof tracker === "string" && /^device_tracker\.[a-z0-9_]{1,250}$/.test(tracker)),
  userId: (value) => value === null || (typeof value === "string" && /^[a-f0-9]{32}$/.test(value)),
  picture: (value) => value === null || (typeof value === "string" && /^\/api\/image\/serve\/[a-f0-9]{32}\/512x512$/.test(value)),
};
const HA_CORE_FIELDS = {
  location_name: (value) => haText(value, true),
  latitude: (value) => haNumberIn(value, -90, 90),
  longitude: (value) => haNumberIn(value, -180, 180),
  elevation: (value) => Number.isInteger(value) && Math.abs(value) <= 10000,
  radius: (value) => Number.isInteger(value) && value >= 0 && value <= 1000000,
  unit_system: (value) => value === "metric" || value === "us_customary",
  time_zone: (value) => typeof value === "string" && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(value),
  currency: (value) => typeof value === "string" && /^[A-Z]{3}$/.test(value),
  country: (value) => typeof value === "string" && /^[A-Z]{2}$/.test(value),
  language: (value) => typeof value === "string" && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(value),
};
const isValidHaCollectionMessage = (message) => {
  const keys = Object.keys(message);
  if (message.type === "get_config") return keys.length === 1;
  if (message.type === "config/core/update") {
    const fields = keys.filter((key) => key !== "type");
    return fields.length > 0 && fields.every((key) => Object.hasOwn(HA_CORE_FIELDS, key) && HA_CORE_FIELDS[key](message[key]));
  }
  const [collection, verb, ...rest] = message.type.split("/");
  const spec = Object.hasOwn(HA_COLLECTIONS, collection) ? HA_COLLECTIONS[collection] : null;
  if (!spec || rest.length > 0) return false;
  const idKey = `${collection}_id`;
  const idOk = typeof message[idKey] === "string" && /^[a-z0-9_]{1,128}$/.test(message[idKey]);
  const fields = keys.filter((key) => key !== "type" && key !== idKey);
  const fieldsOk = fields.every((key) => Object.hasOwn(spec.fields, key) && HA_FIELD_CHECKS[spec.fields[key]](message[key]));
  if (verb === "list") return keys.length === 1;
  if (verb === "create") return !(idKey in message) && fieldsOk && spec.required.every((key) => key in message);
  if (verb === "update") return idOk && fieldsOk && fields.length > 0;
  if (verb === "delete") return idOk && fields.length === 0;
  return false;
};
const ALLOWED_WS_TYPES = new Set([
  "auth/current_user", "auth/list", "auth/sign_path", "config/auth/list", "get_services",
  "weather/get_forecasts", "call_service", "history/history_during_period",
  "logbook/get_events", "frontend/get_system_data", "frontend/set_system_data",
  "energy/get_prefs", "energy/info", "recorder/list_statistic_ids", "recorder/statistics_during_period",
  // House health, read-only: every integration entry's state, and the ZHA
  // network (Home Assistant answers the second to administrators only).
  "config_entries/get", "zha/devices",
  "frontend/get_user_data", "frontend/set_user_data",
  "config/entity_registry/list",
  "config/entity_registry/list_for_display", "config/entity_registry/update",
  // Removing an entity no integration provides any more: exactly { type, entity_id }.
  "config/entity_registry/remove",
  "config/device_registry/list", "config/device_registry/list_for_display",
  "config/device_registry/update", "config/label_registry/list",
  "config/label_registry/list_for_display", "config/area_registry/list",
  "config/area_registry/create",
  "config/area_registry/update", "config/area_registry/delete",
  "config/floor_registry/list", "config/floor_registry/create",
  "config/floor_registry/update", "config/floor_registry/reorder",
  "config/floor_registry/delete",
  "casaui/radio/stations", "casaui/radio/favorite",
  "casaui/tv/session",
  "casaui/entity/last_reported",
  "casaui/consumables/replaced", "casaui/consumables/forget",
  "casaui/config/get", "casaui/config/set",
  "casaui/client_log/report", "casaui/client_log/list",
  "casaui/modes/get", "casaui/modes/set", "casaui/modes/activate",
  "casaui/notifications/get", "casaui/notifications/set", "casaui/notifications/test",
  "casaui/notifications/history", "casaui/notifications/summary",
  "casaui/notifications/item", "casaui/notifications/act",
  "casaui/push/key", "casaui/push/subscribe", "casaui/push/unsubscribe", "casaui/push/test",
  "casaui/music/browse", "casaui/music/search", "casaui/music/item", "casaui/music/play",
  "casaui/music/queue", "casaui/music/queue_command", "casaui/music/favorite", "casaui/music/played",
  "casaui/music/library_add",
  "casaui/device/register", "casaui/device/poll", "casaui/device/state", "casaui/device/list",
  "casaui/device/command", "casaui/device/forget", "casaui/device/link_music",
  "casaui/device/camera_streams", "casaui/device/camera_set", "casaui/device/camera_offer",
  "casaui/device/seen", "casaui/device/note", "casaui/device/log",
  "casaui/ha/summary", "casaui/ha/integrations", "casaui/ha/integration_action",
  "casaui/ha/repairs", "casaui/ha/repair_ignore", "casaui/ha/notifications",
  "casaui/ha/notification_dismiss", "casaui/ha/log", "casaui/ha/log_clear",
  "casaui/ha/backups", "casaui/ha/backup_create", "casaui/ha/backup_delete",
  "casaui/ha/backup_download", "casaui/ha/automation_source", "casaui/ha/automation_move",
  "casaui/ha/addons", "casaui/ha/addon", "casaui/ha/addon_action", "casaui/ha/addon_set",
  "casaui/ha/addon_options", "casaui/ha/addon_logs", "casaui/ha/addon_ingress",
  "casaui/ha/store", "casaui/ha/store_install",
  "casaui/ha/flow_handlers", "casaui/ha/flow_progress", "casaui/ha/flow_start", "casaui/ha/flow_step",
  "casaui/ha/flow_abort", "casaui/ha/flow_ignore", "casaui/ha/users", "casaui/ha/user_create",
  "casaui/ha/user_update", "casaui/ha/user_password", "casaui/ha/user_delete", "casaui/ha/backup_restore",
  "casaui/ha/energy", "casaui/ha/energy_device", "casaui/ha/network", "casaui/ha/network_urls",
  "casaui/ha/network_adapters", "casaui/ha/voice", "casaui/ha/voice_preferred", "casaui/ha/voice_expose",
  "casaui/ha/template", "casaui/ha/action", "casaui/ha/server",
  "casaui/ha/supervisor", "casaui/ha/supervisor_set", "casaui/ha/supervisor_run", "casaui/ha/supervisor_clear",
  "casaui/ha/supervisor_undo", "casaui/ha/supervisor_ask", "casaui/ha/supervisor_chat_clear",
  "casaui/ebloc/list", "casaui/ebloc/apartments", "casaui/ebloc/add", "casaui/ebloc/update",
  "casaui/ebloc/remove",
  "casaui/digi/list", "casaui/digi/sign_in", "casaui/digi/send_code", "casaui/digi/verify",
  "casaui/digi/address", "casaui/digi/remove",
  "casaui/vehicles/list", "casaui/vehicles/save", "casaui/vehicles/remove",
  "casaui/calendar/events", "casaui/calendar/event/create", "casaui/calendar/event/update",
  "casaui/calendar/event/delete", "casaui/places/search",
  ...HA_COLLECTION_WS_TYPES,
]);
// Home Assistant's own settings (casaui/ha/*, custom_components/casaui/ha_admin.py),
// administrators only on the integration's side. These take nothing but { type }.
const HA_ADMIN_BARE_TYPES = new Set([
  "casaui/ha/summary", "casaui/ha/integrations", "casaui/ha/notifications", "casaui/ha/log",
  "casaui/ha/log_clear", "casaui/ha/backups", "casaui/ha/backup_create",
  "casaui/ha/addons", "casaui/ha/store", "casaui/ha/flow_handlers", "casaui/ha/users",
  "casaui/ha/energy", "casaui/ha/network", "casaui/ha/voice",
  "casaui/ha/supervisor", "casaui/ha/supervisor_run", "casaui/ha/supervisor_clear",
  "casaui/ha/supervisor_chat_clear",
]);
// Home Assistant's add-ons (custom_components/casaui/ha_addons.py): these take { type, slug }.
const HA_ADMIN_SLUG_TYPES = new Set([
  "casaui/ha/addon", "casaui/ha/addon_logs", "casaui/ha/addon_ingress", "casaui/ha/store_install",
]);
const HA_ADMIN_ADDON_ACTIONS = new Set(["start", "stop", "restart", "update", "uninstall"]);
const HA_ADMIN_ADDON_SLUG = /^[a-z0-9_-]{1,64}$/;
const HA_ADMIN_INTEGRATION_ACTIONS = new Set(["reload", "enable", "disable", "delete"]);
const HA_ADMIN_ENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HA_ADMIN_ISSUE_ID = /^[A-Za-z0-9_.:-]{1,255}$/;
const HA_ADMIN_LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const HA_ADMIN_BACKUP_ID = /^[A-Za-z0-9_.-]{1,128}$/;
// Adding integrations and the accounts (custom_components/casaui/ha_flows.py, ha_users.py).
const HA_ADMIN_FLOW_HANDLER = /^[a-z0-9_]{1,64}$/;
const HA_ADMIN_FLOW_ID = /^[A-Za-z0-9]{1,64}$/;
const HA_ADMIN_FIELD_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const HA_ADMIN_USER_ID = /^[A-Za-z0-9]{1,64}$/;
const HA_ADMIN_USERNAME = /^[A-Za-z0-9._@-]{1,64}$/;
// Energy, network, voice and the developer tools (custom_components/casaui/ha_system.py).
const HA_ADMIN_ENTITY_ID = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,255}$/;
const HA_ADMIN_STATISTIC_ID = /^[a-z0-9_]{1,64}[.:][a-z0-9_]{1,255}$/;
const HA_ADMIN_ADAPTER_NAME = /^[A-Za-z0-9_.:@-]{1,64}$/;
const HA_ADMIN_PIPELINE_ID = /^[A-Za-z0-9_.-]{1,128}$/;
const HA_ADMIN_URL = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/?$|^https?:\/\/\[[0-9A-Fa-f:.]+\](?::\d{1,5})?\/?$/;
const HA_ADMIN_SERVER_ACTIONS = new Set(["check_config", "reload_all", "restart"]);
// A step's answer: named fields of plain values (or a list of texts), a section one level deep.
const isValidFlowInput = (value) => {
  const scalarOk = (item) => item === null || typeof item === "string" || typeof item === "boolean" ||
    (typeof item === "number" && Number.isFinite(item)) ||
    (Array.isArray(item) && item.length <= 200 && item.every((entry) => typeof entry === "string"));
  if (!isRecord(value) || Array.isArray(value)) return false;
  const ok = Object.entries(value).every(([key, item]) => HA_ADMIN_FIELD_NAME.test(key) && (scalarOk(item) ||
    (isRecord(item) && !Array.isArray(item) &&
      Object.entries(item).every(([inner, innerItem]) => HA_ADMIN_FIELD_NAME.test(inner) && scalarOk(innerItem)))));
  if (!ok) return false;
  try {
    return JSON.stringify(value).length <= 32000;
  } catch {
    return false;
  }
};
const HA_ADMIN_AUTOMATION_ENTITY_ID = /^automation\.[a-z0-9_]{1,250}$/;
const HA_NAME = /^[a-z0-9_]+$/;
// An appliance's consumable (casaui/consumables/*): Home Assistant's device id and Casa UI's own id.
const CONSUMABLE_DEVICE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const CONSUMABLE_ID = /^[a-z0-9_]{1,24}$/;
const REQUEST_ID = /^ha-panel-call-(?:service|api|rest)-\d{10,}-[a-z0-9]+$/;
// The REST channel exists because automation CRUD has no websocket equivalent:
// homeassistant/components/config/automation.py registers an
// EditIdBasedConfigView and nothing else. One route family, three methods.
const REST_AUTOMATION_CONFIG_PREFIX = "config/automation/config/";
const REST_CONFIG_ID = /^[A-Za-z0-9_-]{1,128}$/;
const REST_METHODS = new Set(["GET", "POST", "DELETE"]);
const REST_MAX_PAYLOAD_CHARS = 65536;
// The one Casa UI key left in the frontend system data. The layout, its
// archive and the app configurations are the integration's shared documents.
const DASHBOARD_RESET_MARKER_KEY = "casaui.dashboard-reset.v1";
const FRONTEND_CORE_USER_DATA_KEY = "core";
// Casa UI's own user-data key: the account's sidebar choice, and nothing else.
const CASA_UI_SHELL_USER_DATA_KEY = "casaui_shell";
// The account's look: theme, background, Home's look and the menu entries left
// out, in exactly the shape of src/services/accountPreferences.ts.
const CASA_UI_PREFERENCES_USER_DATA_KEY = "casaui_preferences";
const ACCOUNT_THEMES = new Set(["auto", "light", "dark"]);
const ACCOUNT_BACKGROUNDS = new Set(["neutral", "home-hub", "ocean-mist", "sunset-amber", "forest-glass"]);
const ACCOUNT_WEATHER_SCENES = new Set(["animated", "still", "off"]);
const ACCOUNT_TILE_STYLES = new Set(["outline", "filled"]);
const ACCOUNT_MENU_MODULES = new Set(["tv", "security", "consumi", "automation"]);
const PANEL_URL_PATH = /^[a-z0-9_-]{1,64}$/i;
const CORE_FIELD_NAME = /^[A-Za-z0-9_]{1,64}$/;
// The only path the dashboard may have signed: the signaling socket of the
// WebRTC Camera integration, which the live camera player connects to.
const WEBRTC_SIGNALING_PATH = "/api/webrtc/ws";
// The Casa UI radio relay, for one Music Assistant library station only.
const RADIO_STREAM_PATH = /^\/api\/casaui\/radio\/stream\?uri=library%3A%2F%2Fradio%2F\d{1,9}$/;
// A Music Assistant library station, the only thing a favourite may name.
const LIBRARY_RADIO_URI = /^library:\/\/radio\/\d{1,9}$/;
// A Casa UI TV relay session id (secrets.token_urlsafe(32)), sent back to renew it.
const TV_SESSION_ID = /^[A-Za-z0-9_-]{43}$/;
// The music library (custom_components/casaui/music.py): a Music Assistant
// item of the kinds the page shows, from the library or from a provider
// instance (a podcast's episodes only ever from a provider), and a
// media_player entity. The integration checks the provider and the player too.
const MUSIC_LIBRARY_URI = /^library:\/\/(artist|album|track|playlist|radio|podcast)\/\d{1,12}$/;
const MUSIC_PROVIDER_URI = /^([a-z0-9_]{1,40}(?:--[A-Za-z0-9]{1,40})?):\/\/(artist|album|track|playlist|radio|podcast_episode|podcast)\/([^\u0000-\u001f\u007f]{1,512})$/;
const MUSIC_PARENT_SEGMENT = /(?:^|\/)\.\.(?:\/|$)/;
const MUSIC_PLAYER_ENTITY = /^media_player\.[a-z0-9_]{1,200}$/;
const MUSIC_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const MUSIC_BROWSE_KINDS = new Set(["artists", "albums", "playlists", "tracks", "radios", "podcasts", "recent"]);
// What plays from one of its tracks on (Music Assistant's start_item).
const MUSIC_START_CONTAINER_KINDS = new Set(["album", "playlist"]);
const MUSIC_PLAY_MODES = new Set(["play", "next", "add", "replace_next"]);
const MUSIC_QUEUE_COMMANDS = new Set(["next", "previous", "clear", "autoplay_on", "autoplay_off"]);
// A deep link below the panel, e.g. /casaui/bebe. One lower-case segment.
const PANEL_ROUTE_PATH = /^\/[a-z0-9-]{1,32}$/;
const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isValidService = (domain, service, data) =>
  typeof domain === "string" && HA_NAME.test(domain) &&
  typeof service === "string" && HA_NAME.test(service) && isRecord(data);
const isValidSharedHouseDocument = (value) =>
  isRecord(value) &&
  value.schema === "casaui-house-configuration" &&
  value.version === 1 &&
  Number.isSafeInteger(value.revision) && value.revision > 0 &&
  typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
  typeof value.updatedByUserId === "string" &&
  isRecord(value.dashboard) && Array.isArray(value.dashboard.sections) && Array.isArray(value.dashboard.widgets) &&
  isRecord(value.security) && isRecord(value.rooms);
const isValidDashboardRevisionHistory = (value) =>
  isRecord(value) &&
  value.schema === "casaui-dashboard-revision-history" &&
  value.version === 1 &&
  typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
  Array.isArray(value.entries) && value.entries.length <= 4 &&
  value.entries.every((entry) =>
    isRecord(entry) && Number.isSafeInteger(entry.revision) && entry.revision > 0 &&
    typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt)) &&
    typeof entry.createdByUserId === "string" &&
    isRecord(entry.dashboard) && Array.isArray(entry.dashboard.sections) &&
    Array.isArray(entry.dashboard.widgets)
  );
const isValidDashboardResetMarker = (value) =>
  isRecord(value) &&
  value.schema === "casaui-dashboard-reset" &&
  value.version === 1 &&
  (value.status === "pending" || value.status === "complete") &&
  typeof value.resetId === "string" && /^[a-z0-9-]{8,160}$/i.test(value.resetId) &&
  typeof value.requestedAt === "string" && Number.isFinite(Date.parse(value.requestedAt)) &&
  typeof value.requestedByUserId === "string" && value.requestedByUserId.trim().length > 0 &&
  value.requestedByUserId.length <= 160 &&
  (value.completedAt === undefined ||
    (typeof value.completedAt === "string" && Number.isFinite(Date.parse(value.completedAt)))) &&
  (value.status !== "complete" ||
    (typeof value.completedAt === "string" && Number.isFinite(Date.parse(value.completedAt))));
const isValidAppConfigurations = (value) =>
  isRecord(value) &&
  value.schema === "casaui-app-configurations" &&
  value.version === 1 &&
  Number.isSafeInteger(value.revision) && value.revision > 0 &&
  typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
  typeof value.updatedByUserId === "string" &&
  isRecord(value.apps);
// The Casa UI integration's shared documents, each with the shape it must have.
const SHARED_DOCUMENTS = new Map([
  ["shared_house", isValidSharedHouseDocument],
  ["dashboard_revisions", isValidDashboardRevisionHistory],
  ["app_configurations", isValidAppConfigurations],
]);
// The SHA-256 the integration answers for a stored document, sent back on a write.
const SHARED_DOCUMENT_FINGERPRINT = /^[0-9a-f]{64}$/;
// The integration refuses larger documents; the bridge does not pass them on.
const SHARED_DOCUMENT_MAX_CHARS = 1048576;
const hasOnlyKeys = (message, keys) => Object.keys(message).every((key) => keys.includes(key));
// Casa UI's client error reports: exactly the fields and limits the
// integration takes (custom_components/casaui/client_reports.py).
const CLIENT_LOG_LEVELS = new Set(["error", "warning"]);
const CLIENT_LOG_KINDS = new Set(["crash", "unhandled", "chunk_load", "bridge", "command", "render"]);
const CLIENT_LOG_REPORT_KEYS = Object.freeze([
  "level", "kind", "message", "stack", "version", "route", "user_agent", "device",
  "count", "first_seen", "last_seen",
]);
const CLIENT_LOG_MAX_REPORTS = 20;
const CLIENT_LOG_MAX_REPORT_BYTES = 4096;
const CLIENT_LOG_VERSION = /^[0-9A-Za-z.+_-]{1,40}$/;
// A path only: no query string or fragment can reach Home Assistant's log.
const CLIENT_LOG_ROUTE = /^\/[A-Za-z0-9/_:.-]{0,119}$/;
const CLIENT_LOG_USER_AGENT = /^[A-Za-z0-9 ./_()-]{1,80}$/;
const CLIENT_LOG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const isClientLogTimestamp = (value) =>
  typeof value === "string" && CLIENT_LOG_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
const isValidClientLogReport = (report) => {
  if (!isRecord(report)) return false;
  if (Object.keys(report).length !== CLIENT_LOG_REPORT_KEYS.length) return false;
  if (!CLIENT_LOG_REPORT_KEYS.every((key) => Object.prototype.hasOwnProperty.call(report, key))) return false;
  if (!CLIENT_LOG_LEVELS.has(report.level) || !CLIENT_LOG_KINDS.has(report.kind)) return false;
  if (typeof report.message !== "string" || !report.message.trim() || report.message.length > 500) return false;
  if (report.stack !== null &&
    !(typeof report.stack === "string" && report.stack.length <= 2000 && report.stack.split("\n").length <= 40)) {
    return false;
  }
  if (typeof report.version !== "string" || !CLIENT_LOG_VERSION.test(report.version)) return false;
  if (typeof report.route !== "string" || !CLIENT_LOG_ROUTE.test(report.route)) return false;
  if (typeof report.user_agent !== "string" || !CLIENT_LOG_USER_AGENT.test(report.user_agent)) return false;
  if (report.device !== null && !(typeof report.device === "string" && report.device.length <= 60)) return false;
  if (!Number.isSafeInteger(report.count) || report.count < 1 || report.count > 100000) return false;
  if (!isClientLogTimestamp(report.first_seen) || !isClientLogTimestamp(report.last_seen)) return false;
  if (Date.parse(report.first_seen) > Date.parse(report.last_seen)) return false;
  try {
    return new TextEncoder().encode(JSON.stringify(report)).length <= CLIENT_LOG_MAX_REPORT_BYTES;
  } catch {
    return false;
  }
};
const isValidSharedDocumentWrite = (message) => {
  if (!SHARED_DOCUMENTS.has(message.document)) return false;
  if (!hasOnlyKeys(message, ["type", "document", "value", "expected_fingerprint"])) return false;
  if (!("value" in message) || !("expected_fingerprint" in message)) return false;
  const fingerprint = message.expected_fingerprint;
  if (fingerprint !== null && !(typeof fingerprint === "string" && SHARED_DOCUMENT_FINGERPRINT.test(fingerprint))) {
    return false;
  }
  if (message.value === null) return true;
  if (!SHARED_DOCUMENTS.get(message.document)(message.value)) return false;
  try {
    const encoded = JSON.stringify(message.value);
    return typeof encoded === "string" && encoded.length <= SHARED_DOCUMENT_MAX_CHARS;
  } catch {
    return false;
  }
};
// Casa UI house modes: exactly the document the integration stores
// (custom_components/casaui/house_modes.py), checked mode by mode and action
// by action, at most 64 KiB of UTF-8 JSON.
const HOUSE_MODE_ID = /^[a-z0-9_]{1,32}$/;
const HOUSE_MODE_AREA_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HOUSE_MODE_ENTITY_ID = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}$/;
const HOUSE_MODE_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HOUSE_MODE_NAME_CONTROL = /[\u0000-\u001f\u007f]/;
const HOUSE_MODE_ICONS = new Set(["home", "away", "night", "vacation", "morning", "evening", "movie", "guests", "work", "eco"]);
const HOUSE_MODE_HVAC_MODES = new Set(["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"]);
const HOUSE_MODE_ACTION_KEYS = new Map([
  ["lights", ["kind", "power", "scope", "targets", "brightness"]],
  ["climate", ["kind", "scope", "targets", "hvac_mode", "temperature"]],
  ["covers", ["kind", "position", "scope", "targets"]],
  ["media", ["kind", "command", "scope", "targets"]],
  ["locks", ["kind", "command", "scope", "targets"]],
  ["run", ["kind", "entity"]],
]);
const HOUSE_MODE_DOMAINS = new Map([
  ["lights", "light"], ["climate", "climate"], ["covers", "cover"], ["media", "media_player"], ["locks", "lock"],
]);
const HOUSE_MODES_MAX_BYTES = 65536;
const houseModeExactKeys = (value, keys) => isRecord(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
const houseModeWhole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const houseModeUniqueStrings = (value) => Array.isArray(value) &&
  value.every((entry) => typeof entry === "string") && new Set(value).size === value.length;
const isValidHouseModeTargets = (action, domain) => {
  if (!["all", "areas", "entities"].includes(action.scope) || !houseModeUniqueStrings(action.targets)) return false;
  if (action.scope === "all") return action.targets.length === 0;
  if (action.targets.length < 1 || action.targets.length > 50) return false;
  if (action.scope === "areas") return action.targets.every((target) => HOUSE_MODE_AREA_ID.test(target));
  return action.targets.every((target) => HOUSE_MODE_ENTITY_ID.test(target) && target.split(".")[0] === domain);
};
const isValidHouseModeAction = (action) => {
  if (!isRecord(action) || !HOUSE_MODE_ACTION_KEYS.has(action.kind)) return false;
  if (!houseModeExactKeys(action, HOUSE_MODE_ACTION_KEYS.get(action.kind))) return false;
  if (action.kind === "run") {
    return typeof action.entity === "string" && HOUSE_MODE_ENTITY_ID.test(action.entity) &&
      ["scene", "script"].includes(action.entity.split(".")[0]);
  }
  if (!isValidHouseModeTargets(action, HOUSE_MODE_DOMAINS.get(action.kind))) return false;
  if (action.kind === "lights") {
    return (action.power === "on" || action.power === "off") &&
      (action.brightness === null || (action.power === "on" && houseModeWhole(action.brightness, 1, 100)));
  }
  if (action.kind === "climate") {
    const { hvac_mode: hvacMode, temperature } = action;
    if (hvacMode !== null && !HOUSE_MODE_HVAC_MODES.has(hvacMode)) return false;
    if (temperature === null) return hvacMode !== null;
    return hvacMode !== "off" && typeof temperature === "number" && Number.isFinite(temperature) &&
      temperature >= 4 && temperature <= 100 && Math.abs(temperature * 10 - Math.round(temperature * 10)) < 1e-6;
  }
  if (action.kind === "covers") return action.position === "open" || action.position === "close";
  if (action.kind === "media") return action.command === "pause" || action.command === "turn_off";
  // Modes only lock: unlocking stays on the lock tiles, behind the PIN or passkey.
  return action.command === "lock";
};
const isValidHouseModeTriggers = (triggers, modeId, modeIds) => {
  if (!houseModeExactKeys(triggers, ["away", "arrive", "time", "sun", "from_modes"])) return false;
  const { away, arrive, time, sun, from_modes: fromModes } = triggers;
  if (away !== null && !(houseModeExactKeys(away, ["minutes"]) && houseModeWhole(away.minutes, 0, 720))) return false;
  if (typeof arrive !== "boolean") return false;
  if (time !== null && !(typeof time === "string" && HOUSE_MODE_TIME.test(time))) return false;
  if (sun !== null && !(houseModeExactKeys(sun, ["event", "offset"]) &&
    (sun.event === "sunset" || sun.event === "sunrise") && houseModeWhole(sun.offset, -180, 180))) return false;
  return houseModeUniqueStrings(fromModes) && fromModes.length <= 12 &&
    fromModes.every((other) => other !== modeId && modeIds.has(other));
};
const isValidHouseModes = (modes) => {
  if (!Array.isArray(modes) || modes.length < 1 || modes.length > 12) return false;
  const ids = new Set();
  const names = new Set();
  for (const mode of modes) {
    if (!houseModeExactKeys(mode, ["id", "name", "icon", "actions", "triggers"])) return false;
    if (typeof mode.id !== "string" || !HOUSE_MODE_ID.test(mode.id) || ids.has(mode.id)) return false;
    ids.add(mode.id);
    const { name } = mode;
    if (typeof name !== "string" || !name.trim() || name !== name.trim() || name.length > 40 ||
      HOUSE_MODE_NAME_CONTROL.test(name)) return false;
    const folded = name.toLocaleLowerCase("ro");
    if (names.has(folded)) return false;
    names.add(folded);
    if (!HOUSE_MODE_ICONS.has(mode.icon)) return false;
    if (!Array.isArray(mode.actions) || mode.actions.length > 30 || !mode.actions.every(isValidHouseModeAction)) return false;
  }
  if (!modes.every((mode) => isValidHouseModeTriggers(mode.triggers, mode.id, ids))) return false;
  try {
    return new TextEncoder().encode(JSON.stringify({ modes })).length <= HOUSE_MODES_MAX_BYTES;
  } catch {
    return false;
  }
};
// Casa UI's notification rules: exactly the document the integration stores
// (custom_components/casaui/notification_rules.py), checked rule by rule.
const NOTIFICATION_RULE_ID = /^[a-z0-9]{1,24}$/;
const NOTIFICATION_ENTITY_ID = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}$/;
const NOTIFICATION_RECIPIENT = /^(?:person\.[a-z0-9_]{1,64}|mobile_app_[a-z0-9_]{1,64})$/;
// A push service address and a subscription's keys (casaui/push/*).
const PUSH_KEY = /^[A-Za-z0-9_-]{16,128}$/;
const isPushEndpoint = (value) =>
  typeof value === "string" && value.length <= 1024 && value.startsWith("https://");
const NOTIFICATION_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const NOTIFICATION_CONTROL = /[\u0000-\u001f\u007f]/;
const NOTIFICATION_COMMON_KEYS = Object.freeze([
  "id", "kind", "name", "enabled", "entities", "minutes", "recipients", "quiet_hours", "repeat_minutes",
]);
const NOTIFICATION_KIND_KEYS = new Map([
  ["left_open", []], ["left_on", ["mode"]], ["unavailable", []], ["low_battery", ["threshold"]],
  ["safety", []], ["custom", ["state", "action", "message"]],
]);
const NOTIFICATION_MINUTES = new Map([
  ["left_open", [1, 1440]], ["unavailable", [1, 1440]], ["low_battery", [0, 0]], ["safety", [0, 0]],
  ["custom", [0, 1440]], ["left_on:away", [0, 240]], ["left_on:duration", [30, 2880]],
]);
// Which entities a template may watch (null: any), and what a button may act on.
const NOTIFICATION_DOMAINS = new Map([
  ["left_open", ["binary_sensor", "cover"]],
  ["left_on", ["light", "switch", "fan", "media_player", "climate", "input_boolean", "humidifier"]],
  ["unavailable", null], ["low_battery", ["sensor", "binary_sensor"]], ["safety", ["binary_sensor"]], ["custom", null],
]);
const NOTIFICATION_VERB_DOMAINS = new Map([
  ["off", ["light", "switch", "fan", "media_player", "climate", "input_boolean", "humidifier", "siren"]],
  ["on", ["light", "switch", "fan", "input_boolean", "humidifier"]],
  ["close", ["cover", "valve"]], ["lock", ["lock"]],
]);
const NOTIFICATIONS_MAX_CHARS = 1048576;
const notificationExactKeys = (value, keys) => isRecord(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
const notificationWhole = (value, [min, max]) => Number.isInteger(value) && value >= min && value <= max;
const notificationText = (value, max, required) => typeof value === "string" && value.length <= max &&
  (!required || value.trim().length > 0) && !NOTIFICATION_CONTROL.test(value);
const notificationList = (value, max, pattern) => Array.isArray(value) && value.length <= max &&
  value.every((entry) => typeof entry === "string" && pattern.test(entry)) && new Set(value).size === value.length;
const isValidNotificationRule = (rule) => {
  if (!isRecord(rule) || !NOTIFICATION_KIND_KEYS.has(rule.kind)) return false;
  const kind = rule.kind;
  if (!notificationExactKeys(rule, [...NOTIFICATION_COMMON_KEYS, ...NOTIFICATION_KIND_KEYS.get(kind)])) return false;
  if (typeof rule.id !== "string" || !NOTIFICATION_RULE_ID.test(rule.id) || rule.id === "test") return false;
  if (!notificationText(rule.name, 60, false) || typeof rule.enabled !== "boolean") return false;
  if (!notificationList(rule.entities, 50, NOTIFICATION_ENTITY_ID)) return false;
  if (rule.entities.length === 0 && kind !== "low_battery" && kind !== "safety") return false;
  const domains = NOTIFICATION_DOMAINS.get(kind);
  if (domains && !rule.entities.every((entity) => domains.includes(entity.split(".")[0]))) return false;
  if (kind === "left_on" && rule.mode !== "away" && rule.mode !== "duration") return false;
  if (!notificationWhole(rule.minutes, NOTIFICATION_MINUTES.get(kind === "left_on" ? `left_on:${rule.mode}` : kind))) return false;
  if (!notificationList(rule.recipients, 10, NOTIFICATION_RECIPIENT) || rule.recipients.length === 0) return false;
  const quiet = rule.quiet_hours;
  if (quiet !== null && !(notificationExactKeys(quiet, ["start", "end"]) &&
    typeof quiet.start === "string" && NOTIFICATION_TIME.test(quiet.start) &&
    typeof quiet.end === "string" && NOTIFICATION_TIME.test(quiet.end) && quiet.start !== quiet.end)) return false;
  if (rule.repeat_minutes !== null &&
    (kind === "low_battery" || !notificationWhole(rule.repeat_minutes, kind === "safety" ? [5, 1440] : [15, 1440]))) {
    return false;
  }
  if (kind === "low_battery" && !notificationWhole(rule.threshold, [5, 50])) return false;
  if (kind === "custom") {
    if (!notificationText(rule.state, 64, true) || !notificationText(rule.message, 160, false)) return false;
    const action = rule.action;
    if (action !== null) {
      if (!notificationExactKeys(action, ["verb", "entity_id"]) || !NOTIFICATION_VERB_DOMAINS.has(action.verb)) return false;
      const allowed = NOTIFICATION_VERB_DOMAINS.get(action.verb);
      if (action.entity_id !== null) {
        if (typeof action.entity_id !== "string" || !NOTIFICATION_ENTITY_ID.test(action.entity_id)) return false;
        if (!allowed.includes(action.entity_id.split(".")[0])) return false;
      } else if (!rule.entities.every((entity) => allowed.includes(entity.split(".")[0]))) {
        return false;
      }
    }
  }
  return true;
};
const isValidNotificationsDocument = (value) =>
  notificationExactKeys(value, ["schema", "version", "rules"]) &&
  value.schema === "casaui-notifications" && value.version === 1 &&
  Array.isArray(value.rules) && value.rules.length <= 50 && value.rules.every(isValidNotificationRule) &&
  new Set(value.rules.map((rule) => rule.id)).size === value.rules.length;
const isValidNotificationsWrite = (message) => {
  if (!notificationExactKeys(message, ["type", "value", "expected_fingerprint"])) return false;
  const fingerprint = message.expected_fingerprint;
  if (fingerprint !== null && !(typeof fingerprint === "string" && SHARED_DOCUMENT_FINGERPRINT.test(fingerprint))) {
    return false;
  }
  if (!isValidNotificationsDocument(message.value)) return false;
  try {
    const encoded = JSON.stringify(message.value);
    return typeof encoded === "string" && encoded.length <= NOTIFICATIONS_MAX_CHARS;
  } catch {
    return false;
  }
};
const isValidCoreUserData = (value) => {
  if (!isRecord(value)) return false;
  const fields = Object.keys(value);
  if (fields.length > 32) return false;
  if (!fields.every((field) => CORE_FIELD_NAME.test(field))) return false;
  if ("default_panel" in value) {
    const panel = value.default_panel;
    const clears = panel === null || panel === undefined;
    if (!clears && !(typeof panel === "string" && PANEL_URL_PATH.test(panel))) return false;
  }
  try {
    return JSON.stringify(value).length <= 8192;
  } catch {
    return false;
  }
};
const isValidCasaUiShellUserData = (value) =>
  isRecord(value) && hasOnlyKeys(value, ["hide_sidebar"]) && typeof value.hide_sidebar === "boolean";
const isValidAccountPreferences = (value) =>
  isRecord(value) && hasOnlyKeys(value, ["theme", "background", "look", "hidden_menu"]) &&
  ACCOUNT_THEMES.has(value.theme) && ACCOUNT_BACKGROUNDS.has(value.background) &&
  isRecord(value.look) && hasOnlyKeys(value.look, ["weatherScene", "weatherGlass", "activeTiles"]) &&
  ACCOUNT_WEATHER_SCENES.has(value.look.weatherScene) && typeof value.look.weatherGlass === "boolean" &&
  ACCOUNT_TILE_STYLES.has(value.look.activeTiles) &&
  Array.isArray(value.hidden_menu) && value.hidden_menu.length <= ACCOUNT_MENU_MODULES.size &&
  new Set(value.hidden_menu).size === value.hidden_menu.length &&
  value.hidden_menu.every((id) => ACCOUNT_MENU_MODULES.has(id));
// Home Assistant's energy settings and long-term statistics, read-only, in the
// shapes of src/services/energyStatisticsProtocol.ts.
const ENERGY_WS_TYPES = new Set([
  "energy/get_prefs", "energy/info", "recorder/list_statistic_ids", "recorder/statistics_during_period",
]);
const STATISTIC_ID = /^[a-z0-9_]{1,64}[.:][a-z0-9_]{1,191}$/;
const STATISTICS_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const STATISTICS_PERIODS = new Set(["5minute", "hour", "day", "week", "month"]);
const STATISTICS_TYPES = new Set(["change", "last_reset", "max", "mean", "min", "state", "sum"]);
const STATISTICS_UNITS = new Map([["energy", new Set(["Wh", "kWh", "MWh"])], ["power", new Set(["W", "kW"])]]);
const STATISTICS_MAX_IDS = 64;
const isStatisticsTimestamp = (value) =>
  typeof value === "string" && STATISTICS_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
const isValidStatisticsQuery = (message) => {
  if (!hasOnlyKeys(message, ["type", "start_time", "end_time", "statistic_ids", "period", "types", "units"])) return false;
  if (!isStatisticsTimestamp(message.start_time)) return false;
  if (message.end_time !== undefined &&
    !(isStatisticsTimestamp(message.end_time) && Date.parse(message.end_time) > Date.parse(message.start_time))) {
    return false;
  }
  const ids = message.statistic_ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > STATISTICS_MAX_IDS || new Set(ids).size !== ids.length) {
    return false;
  }
  if (!ids.every((id) => typeof id === "string" && STATISTIC_ID.test(id))) return false;
  if (!STATISTICS_PERIODS.has(message.period)) return false;
  if (message.types !== undefined) {
    const types = message.types;
    if (!Array.isArray(types) || types.length < 1 || types.length > STATISTICS_TYPES.size ||
      new Set(types).size !== types.length || !types.every((type) => STATISTICS_TYPES.has(type))) {
      return false;
    }
  }
  if (message.units !== undefined) {
    if (!isRecord(message.units)) return false;
    for (const [unitClass, unit] of Object.entries(message.units)) {
      if (!STATISTICS_UNITS.has(unitClass) || !STATISTICS_UNITS.get(unitClass).has(unit)) return false;
    }
  }
  return true;
};
const isValidEnergyMessage = (message) => {
  if (message.type === "energy/get_prefs" || message.type === "energy/info") return hasOnlyKeys(message, ["type"]);
  if (message.type === "recorder/list_statistic_ids") {
    return hasOnlyKeys(message, ["type", "statistic_type"]) &&
      (message.statistic_type === undefined || message.statistic_type === "sum" || message.statistic_type === "mean");
  }
  return isValidStatisticsQuery(message);
};
// The kind a music URI stands for, or null when it is none of the above.
const musicUriKind = (value) => {
  if (typeof value !== "string" || value.length > 600) return null;
  const library = MUSIC_LIBRARY_URI.exec(value);
  if (library) return library[1];
  const match = MUSIC_PROVIDER_URI.exec(value);
  return match && match[1] !== "library" && !MUSIC_PARENT_SEGMENT.test(match[3]) ? match[2] : null;
};
const isMusicUri = (value) => musicUriKind(value) !== null;
const isWholeIn = (value, minimum, maximum) =>
  typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
const musicExactKeys = (message, required, optional = []) =>
  required.every((key) => key in message) &&
  Object.keys(message).every((key) => required.includes(key) || optional.includes(key));
const isOptionalWhole = (value, minimum, maximum) => value === undefined || isWholeIn(value, minimum, maximum);
const isValidMusicMessage = (message) => {
  const isPlayer = typeof message.player === "string" && MUSIC_PLAYER_ENTITY.test(message.player);
  switch (message.type) {
    case "casaui/music/browse":
      // Exactly { type, kind, page } plus limit (1-50) and favorite.
      return musicExactKeys(message, ["type", "kind", "page"], ["limit", "favorite"]) &&
        MUSIC_BROWSE_KINDS.has(message.kind) && isWholeIn(message.page, 0, 10000) &&
        isOptionalWhole(message.limit, 1, 50) &&
        (message.favorite === undefined || typeof message.favorite === "boolean");
    case "casaui/music/search": {
      // Exactly { type, query } plus limit (1-25) and catalog (the providers'
      // catalogues as well as the library); 1-100 characters, one line.
      const query = typeof message.query === "string" ? message.query.trim() : "";
      return musicExactKeys(message, ["type", "query"], ["limit", "catalog"]) &&
        query.length > 0 && query.length <= 100 && !MUSIC_CONTROL_CHARACTERS.test(query) &&
        isOptionalWhole(message.limit, 1, 25) &&
        (message.catalog === undefined || typeof message.catalog === "boolean");
    }
    case "casaui/music/item":
      // Exactly { type, uri } plus the page (0-1000) and limit (1-50) of its
      // tracks or episodes; a single episode has no page of its own.
      return musicExactKeys(message, ["type", "uri"], ["page", "limit"]) && isMusicUri(message.uri) &&
        musicUriKind(message.uri) !== "podcast_episode" &&
        isOptionalWhole(message.page, 0, 1000) && isOptionalWhole(message.limit, 1, 50);
    case "casaui/music/play":
      // Exactly { type, uris, player, mode }: 1-50 distinct items, one player;
      // plus start, a track, only with one album or playlist played now; or
      // radio (true, never with start), to go on with tracks like the items.
      return musicExactKeys(message, ["type", "uris", "player", "mode"], ["start", "radio"]) && Array.isArray(message.uris) &&
        (message.radio === undefined || (message.radio === true && message.start === undefined)) &&
        message.uris.length >= 1 && message.uris.length <= 50 && message.uris.every(isMusicUri) &&
        new Set(message.uris).size === message.uris.length && isPlayer && MUSIC_PLAY_MODES.has(message.mode) &&
        (message.start === undefined || (message.mode === "play" && message.uris.length === 1 &&
          MUSIC_START_CONTAINER_KINDS.has(musicUriKind(message.uris[0])) && musicUriKind(message.start) === "track"));
    case "casaui/music/queue":
      // Exactly { type, player } plus page (0-10000) and limit (1-50).
      return musicExactKeys(message, ["type", "player"], ["page", "limit"]) && isPlayer &&
        isOptionalWhole(message.page, 0, 10000) && isOptionalWhole(message.limit, 1, 50);
    case "casaui/music/queue_command":
      // Exactly { type, player, command }: next, previous, clear, or the
      // queue's "go on with similar tracks" setting on or off.
      return musicExactKeys(message, ["type", "player", "command"]) && isPlayer &&
        MUSIC_QUEUE_COMMANDS.has(message.command);
    case "casaui/music/favorite":
      // Exactly { type, uri, favorite }: one library item, on or off; or a
      // provider's item (never a single episode), on only.
      return musicExactKeys(message, ["type", "uri", "favorite"]) &&
        typeof message.uri === "string" && typeof message.favorite === "boolean" &&
        (MUSIC_LIBRARY_URI.test(message.uri) ||
          (message.favorite === true && musicUriKind(message.uri) !== null && musicUriKind(message.uri) !== "podcast_episode"));
    case "casaui/music/library_add": {
      // Exactly { type, uri }: one provider item (never a library item or a
      // single episode) to add to the library.
      const kind = musicUriKind(message.uri);
      return musicExactKeys(message, ["type", "uri"]) && kind !== null && kind !== "podcast_episode" &&
        !MUSIC_LIBRARY_URI.test(message.uri);
    }
    case "casaui/music/played":
      // Exactly { type, uri, played }: one podcast episode, played or not.
      return musicExactKeys(message, ["type", "uri", "played"]) &&
        musicUriKind(message.uri) === "podcast_episode" && typeof message.played === "boolean";
    default:
      return false;
  }
};
// A browser that opted in as a device: what it says about itself is a flat
// record of known keys with plain values, which the integration cleans.
const DEVICE_ID = /^[a-f0-9]{32}$/;
const DEVICE_ROUTE = /^\/(?!\/)[A-Za-z0-9/_?=&.-]{0,200}$/;
const DEVICE_STATE_KEYS = new Set(["playback", "volume", "muted", "position", "duration", "audio", "visible", "page",
  "battery", "charging", "screen", "app", "version", "camera", "dim", "locked", "recovery"]);
const DEVICE_MESSAGE_ID = /^[a-f0-9]{16}$/;
const DEVICE_CAMERA_STREAM = /^[a-z0-9_]{1,40}$/;
const isDeviceLine = (value, maximum) => {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return text.length > 0 && text.length <= maximum && !MUSIC_CONTROL_CHARACTERS.test(text);
};
const isDeviceState = (value) => isRecord(value) && Object.entries(value).every(([key, entry]) =>
  DEVICE_STATE_KEYS.has(key) && (entry === null || typeof entry === "boolean" || typeof entry === "number" ||
    (typeof entry === "string" && entry.length <= 200)));
const isValidDeviceMessage = (message) => {
  if (message.type === "casaui/device/list" || message.type === "casaui/device/camera_streams") {
    return musicExactKeys(message, ["type"]);
  }
  if (typeof message.device_id !== "string" || !DEVICE_ID.test(message.device_id)) return false;
  switch (message.type) {
    case "casaui/device/register":
      // Exactly { type, device_id, name }: one line of 1-60 characters.
      return musicExactKeys(message, ["type", "device_id", "name"]) && isDeviceLine(message.name, 60);
    case "casaui/device/poll":
    case "casaui/device/state":
      // Exactly { type, device_id, state }.
      return musicExactKeys(message, ["type", "device_id", "state"]) && isDeviceState(message.state);
    case "casaui/device/command":
      // reload, sleep, wake, black, unlock; navigate with a Casa UI route; message with one line of 1-300
      // characters (and keep: true to leave it on screen); dim with a level of 0-90; lock with 5-600 seconds;
      // rename with one line of 1-60 characters.
      if (["reload", "sleep", "wake", "black", "unlock", "camera_on", "camera_off"].includes(message.command)) {
        return musicExactKeys(message, ["type", "device_id", "command"]);
      }
      if (message.command === "navigate") {
        return musicExactKeys(message, ["type", "device_id", "command", "route"]) &&
          typeof message.route === "string" && DEVICE_ROUTE.test(message.route) && !message.route.includes("..");
      }
      if (message.command === "dim") {
        return musicExactKeys(message, ["type", "device_id", "command", "level"]) &&
          Number.isInteger(message.level) && message.level >= 0 && message.level <= 90;
      }
      if (message.command === "lock") {
        return musicExactKeys(message, ["type", "device_id", "command", "seconds"]) &&
          Number.isInteger(message.seconds) && message.seconds >= 5 && message.seconds <= 600;
      }
      if (message.command === "rename") {
        return musicExactKeys(message, ["type", "device_id", "command", "name"]) && isDeviceLine(message.name, 60);
      }
      if (message.command === "recovery") {
        // Whether the device reloads itself once Home Assistant answers again.
        return musicExactKeys(message, ["type", "device_id", "command", "enabled"]) && typeof message.enabled === "boolean";
      }
      // message: keep and chime, when there, are true (left out, the message goes away by itself, silently).
      if (message.command !== "message" || !isDeviceLine(message.text, 300)) return false;
      return musicExactKeys(message, ["type", "device_id", "command", "text"], ["keep", "chime"]) &&
        (!("keep" in message) || message.keep === true) && (!("chime" in message) || message.chime === true);
    case "casaui/device/seen":
      // Exactly { type, device_id, message_id }: the id the integration gave the message.
      return musicExactKeys(message, ["type", "device_id", "message_id"]) &&
        typeof message.message_id === "string" && DEVICE_MESSAGE_ID.test(message.message_id);
    case "casaui/device/note":
      // Exactly { type, device_id, event: "recovered", offline_seconds }: 0 to 30 days.
      return musicExactKeys(message, ["type", "device_id", "event", "offline_seconds"]) &&
        message.event === "recovered" && Number.isInteger(message.offline_seconds) &&
        message.offline_seconds >= 0 && message.offline_seconds <= 2592000;
    case "casaui/device/log":
      // Exactly { type, device_id }, like forget and link_music below.
    case "casaui/device/forget":
    case "casaui/device/link_music":
      return musicExactKeys(message, ["type", "device_id"]);
    case "casaui/device/camera_set":
      // Exactly { type, device_id, stream }: a go2rtc stream name, or null for none.
      return musicExactKeys(message, ["type", "device_id", "stream"]) &&
        (message.stream === null || (typeof message.stream === "string" && DEVICE_CAMERA_STREAM.test(message.stream)));
    case "casaui/device/camera_offer":
      // Exactly { type, device_id, sdp }: a WebRTC session description of at most 30 000 characters.
      return musicExactKeys(message, ["type", "device_id", "sdp"]) && typeof message.sdp === "string" &&
        message.sdp.startsWith("v=0") && message.sdp.length <= 30000;
    default:
      return false;
  }
};
const isValidHaAdminMessage = (message) => {
  const exactly = (keys) => Object.keys(message).every((key) => keys.includes(key)) && keys.every((key) => key in message);
  // Exactly these keys, of which the optional ones may be left out.
  const within = (required, optional) => Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message);
  const slugOk = () => typeof message.slug === "string" && HA_ADMIN_ADDON_SLUG.test(message.slug);
  const languageOk = () => !("language" in message) ||
    (typeof message.language === "string" && HA_ADMIN_LANGUAGE.test(message.language));
  const flowIdOk = () => typeof message.flow_id === "string" && HA_ADMIN_FLOW_ID.test(message.flow_id);
  const userIdOk = () => typeof message.user_id === "string" && HA_ADMIN_USER_ID.test(message.user_id);
  const nameOk = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 100 &&
    !/[\u0000-\u001f\u007f]/.test(value);
  const passwordOk = (value) => typeof value === "string" && value.length >= 1 && value.length <= 256;
  if (HA_ADMIN_BARE_TYPES.has(message.type)) return exactly(["type"]);
  if (HA_ADMIN_SLUG_TYPES.has(message.type)) return exactly(["type", "slug"]) && slugOk();
  switch (message.type) {
    case "casaui/ha/addon_action":
      // { type, slug, action, backup? }: backup only with an update.
      return within(["type", "slug", "action"], ["backup"]) && slugOk() && HA_ADMIN_ADDON_ACTIONS.has(message.action) &&
        (!("backup" in message) || (message.action === "update" && typeof message.backup === "boolean"));
    case "casaui/ha/addon_set": {
      // { type, slug } and at least one of boot, watchdog, auto_update.
      const changes = ["boot", "watchdog", "auto_update"].filter((key) => key in message);
      return within(["type", "slug"], ["boot", "watchdog", "auto_update"]) && slugOk() && changes.length > 0 &&
        (!("boot" in message) || message.boot === "auto" || message.boot === "manual") &&
        (!("watchdog" in message) || typeof message.watchdog === "boolean") &&
        (!("auto_update" in message) || typeof message.auto_update === "boolean");
    }
    case "casaui/ha/addon_options": {
      // Exactly { type, slug, options }: a plain object, at most 64000 characters as JSON.
      if (!exactly(["type", "slug", "options"]) || !slugOk() || !isRecord(message.options) || Array.isArray(message.options)) return false;
      try {
        return JSON.stringify(message.options).length <= 64000;
      } catch {
        return false;
      }
    }
    case "casaui/ha/integration_action":
      // Exactly { type, entry_id, action }: one entry, one of four actions.
      return exactly(["type", "entry_id", "action"]) && typeof message.entry_id === "string" &&
        HA_ADMIN_ENTRY_ID.test(message.entry_id) && HA_ADMIN_INTEGRATION_ACTIONS.has(message.action);
    case "casaui/ha/repairs":
      // Exactly { type, language }.
      return exactly(["type", "language"]) && typeof message.language === "string" && HA_ADMIN_LANGUAGE.test(message.language);
    case "casaui/ha/repair_ignore":
      // Exactly { type, domain, issue_id, ignore }.
      return exactly(["type", "domain", "issue_id", "ignore"]) && typeof message.domain === "string" &&
        /^[a-z0-9_]{1,64}$/.test(message.domain) && typeof message.issue_id === "string" &&
        HA_ADMIN_ISSUE_ID.test(message.issue_id) && typeof message.ignore === "boolean";
    case "casaui/ha/notification_dismiss":
      // Exactly { type, notification_id }: one notification, or "*" for all.
      return exactly(["type", "notification_id"]) && typeof message.notification_id === "string" &&
        message.notification_id.length >= 1 && message.notification_id.length <= 255 &&
        !/[\u0000-\u001f\u007f]/.test(message.notification_id);
    case "casaui/ha/backup_delete":
    case "casaui/ha/backup_download":
      // Exactly { type, backup_id }.
      return exactly(["type", "backup_id"]) && typeof message.backup_id === "string" &&
        HA_ADMIN_BACKUP_ID.test(message.backup_id);
    case "casaui/ha/automation_source":
    case "casaui/ha/automation_move":
      // Exactly { type, entity_id }: one automation entity.
      return exactly(["type", "entity_id"]) && typeof message.entity_id === "string" &&
        HA_ADMIN_AUTOMATION_ENTITY_ID.test(message.entity_id);
    case "casaui/ha/flow_progress":
      // { type, language? }.
      return within(["type"], ["language"]) && languageOk();
    case "casaui/ha/flow_start":
      // { type, handler, language? }: one integration's domain.
      return within(["type", "handler"], ["language"]) && typeof message.handler === "string" &&
        HA_ADMIN_FLOW_HANDLER.test(message.handler) && languageOk();
    case "casaui/ha/flow_step":
      // { type, flow_id, user_input?, language? }.
      return within(["type", "flow_id"], ["user_input", "language"]) && flowIdOk() && languageOk() &&
        (!("user_input" in message) || isValidFlowInput(message.user_input));
    case "casaui/ha/flow_abort":
    case "casaui/ha/flow_ignore":
      // Exactly { type, flow_id }.
      return exactly(["type", "flow_id"]) && flowIdOk();
    case "casaui/ha/user_create":
      // { type, name, username, password, admin?, local_only? }.
      return within(["type", "name", "username", "password"], ["admin", "local_only"]) && nameOk(message.name) &&
        typeof message.username === "string" && HA_ADMIN_USERNAME.test(message.username) && passwordOk(message.password) &&
        (!("admin" in message) || typeof message.admin === "boolean") &&
        (!("local_only" in message) || typeof message.local_only === "boolean");
    case "casaui/ha/user_update": {
      // { type, user_id } and one or more of name, admin, active, local_only.
      const changes = ["name", "admin", "active", "local_only"].filter((key) => key in message);
      return within(["type", "user_id"], ["name", "admin", "active", "local_only"]) && userIdOk() && changes.length > 0 &&
        (!("name" in message) || nameOk(message.name)) &&
        ["admin", "active", "local_only"].every((key) => !(key in message) || typeof message[key] === "boolean");
    }
    case "casaui/ha/user_password":
      // Exactly { type, user_id, password }.
      return exactly(["type", "user_id", "password"]) && userIdOk() && passwordOk(message.password);
    case "casaui/ha/user_delete":
      // Exactly { type, user_id }.
      return exactly(["type", "user_id"]) && userIdOk();
    case "casaui/ha/energy_device":
      // { type, statistic_id, add, name? }: one energy sensor followed, or no longer.
      return within(["type", "statistic_id", "add"], ["name"]) && typeof message.statistic_id === "string" &&
        HA_ADMIN_STATISTIC_ID.test(message.statistic_id) && typeof message.add === "boolean" &&
        (!("name" in message) || (typeof message.name === "string" && message.name.length <= 100));
    case "casaui/ha/network_urls": {
      // { type } and internal_url, external_url or both: "" or http(s), a host and maybe a port.
      const urlOk = (value) => typeof value === "string" && (value === "" || (value.length <= 255 && HA_ADMIN_URL.test(value)));
      return within(["type"], ["internal_url", "external_url"]) && ("internal_url" in message || "external_url" in message) &&
        (!("internal_url" in message) || urlOk(message.internal_url)) &&
        (!("external_url" in message) || urlOk(message.external_url));
    }
    case "casaui/ha/network_adapters":
      // Exactly { type, adapters }: up to 32 adapter names; none means automatic.
      return exactly(["type", "adapters"]) && Array.isArray(message.adapters) && message.adapters.length <= 32 &&
        message.adapters.every((name) => typeof name === "string" && HA_ADMIN_ADAPTER_NAME.test(name));
    case "casaui/ha/voice_preferred":
      // Exactly { type, pipeline_id }.
      return exactly(["type", "pipeline_id"]) && typeof message.pipeline_id === "string" &&
        HA_ADMIN_PIPELINE_ID.test(message.pipeline_id);
    case "casaui/ha/voice_expose":
      // Exactly { type, entity_ids, expose }: 1 to 500 entities.
      return exactly(["type", "entity_ids", "expose"]) && Array.isArray(message.entity_ids) &&
        message.entity_ids.length >= 1 && message.entity_ids.length <= 500 &&
        message.entity_ids.every((id) => typeof id === "string" && HA_ADMIN_ENTITY_ID.test(id)) &&
        typeof message.expose === "boolean";
    case "casaui/ha/template":
      // Exactly { type, template }: at most 20000 characters.
      return exactly(["type", "template"]) && typeof message.template === "string" && message.template.length >= 1 &&
        message.template.length <= 20000;
    case "casaui/ha/action": {
      // { type, domain, service, data? }: data a plain object, at most 32000 characters as JSON.
      if (!within(["type", "domain", "service"], ["data"])) return false;
      if (typeof message.domain !== "string" || !/^[a-z0-9_]{1,64}$/.test(message.domain)) return false;
      if (typeof message.service !== "string" || !/^[a-z0-9_]{1,64}$/.test(message.service)) return false;
      if (!("data" in message)) return true;
      if (!isRecord(message.data) || Array.isArray(message.data)) return false;
      try {
        return JSON.stringify(message.data).length <= 32000;
      } catch {
        return false;
      }
    }
    case "casaui/ha/supervisor_set": {
      // { type } and at least one of enabled, ignore, unignore, ai_enabled, ai_entity.
      const settings = Object.keys(message).filter((key) => key !== "type");
      const entryOk = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
      return settings.length >= 1 &&
        settings.every((key) => ["enabled", "ignore", "unignore", "ai_enabled", "ai_entity"].includes(key)) &&
        (!("enabled" in message) || typeof message.enabled === "boolean") &&
        (!("ai_enabled" in message) || typeof message.ai_enabled === "boolean") &&
        (!("ignore" in message) || entryOk(message.ignore)) &&
        (!("unignore" in message) || entryOk(message.unignore)) &&
        (!("ai_entity" in message) || message.ai_entity === null ||
          (typeof message.ai_entity === "string" && /^ai_task\.[a-z0-9_]{1,250}$/.test(message.ai_entity)));
    }
    case "casaui/ha/supervisor_undo":
      // Exactly { type, row_id }: a journal row's id, 16 hex digits.
      return exactly(["type", "row_id"]) && typeof message.row_id === "string" && /^[0-9a-f]{16}$/.test(message.row_id);
    case "casaui/ha/supervisor_ask":
      // { type, message, mode? }: a question to the AI, 1 to 1000 characters
      // (line breaks allowed, no other control characters); mode chat or fix.
      return within(["type", "message"], ["mode"]) && typeof message.message === "string" &&
        message.message.trim().length >= 1 && message.message.length <= 1000 &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message.message) &&
        (!("mode" in message) || message.mode === "chat" || message.mode === "fix");
    case "casaui/ha/server":
      // Exactly { type, action }: check_config, reload_all or restart.
      return exactly(["type", "action"]) && HA_ADMIN_SERVER_ACTIONS.has(message.action);
    case "casaui/ha/backup_restore":
      // { type, backup_id, everything?, password? }.
      return within(["type", "backup_id"], ["everything", "password"]) && typeof message.backup_id === "string" &&
        HA_ADMIN_BACKUP_ID.test(message.backup_id) &&
        (!("everything" in message) || typeof message.everything === "boolean") &&
        (!("password" in message) || passwordOk(message.password));
    default:
      return false;
  }
};
// The e-bloc.ro apartments (casaui/ebloc/*, custom_components/casaui/ebloc_ws.py),
// administrators only on the integration's side.
const EBLOC_APARTMENT_KEY = /^\d{1,12}_\d{1,12}$/;
const EBLOC_SUBENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isValidEblocMessage = (message) => {
  const exactly = (keys) => Object.keys(message).every((key) => keys.includes(key)) && keys.every((key) => key in message);
  const username = (value) => typeof value === "string" && value.trim().length >= 3 && value.length <= 254 &&
    !/[\u0000-\u001f\u007f]/.test(value);
  const password = (value) => typeof value === "string" && value.length >= 1 && value.length <= 256;
  switch (message.type) {
    case "casaui/ebloc/list":
      return exactly(["type"]);
    case "casaui/ebloc/apartments":
      // Exactly { type, username, password }: the portal's e-mail address and password.
      return exactly(["type", "username", "password"]) && username(message.username) && password(message.password);
    case "casaui/ebloc/add":
      // Exactly { type, username, password, apartment }: one apartment key, such as "1024_12".
      return exactly(["type", "username", "password", "apartment"]) && username(message.username) &&
        password(message.password) && typeof message.apartment === "string" && EBLOC_APARTMENT_KEY.test(message.apartment);
    case "casaui/ebloc/update":
      // Exactly { type, subentry_id, username, password }.
      return exactly(["type", "subentry_id", "username", "password"]) && typeof message.subentry_id === "string" &&
        EBLOC_SUBENTRY_ID.test(message.subentry_id) && username(message.username) && password(message.password);
    case "casaui/ebloc/remove":
      // Exactly { type, subentry_id }.
      return exactly(["type", "subentry_id"]) && typeof message.subentry_id === "string" &&
        EBLOC_SUBENTRY_ID.test(message.subentry_id);
    default:
      return false;
  }
};
// The DIGI accounts (casaui/digi/*, custom_components/casaui/digi_ws.py),
// administrators only on the integration's side. A sign-in goes step by step
// under its login_id; a method and an address are named by their place.
const DIGI_SUBENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DIGI_LOGIN_ID = /^[a-f0-9]{32}$/;
const DIGI_CHOICE = /^\d{1,2}$/;
const DIGI_CODE = /^\s*[A-Za-z0-9]{4,10}\s*$/;
const isValidDigiMessage = (message) => {
  const exactly = (keys, optional = []) => Object.keys(message).every((key) => keys.includes(key) || optional.includes(key)) &&
    keys.every((key) => key in message);
  const text = (value, pattern) => typeof value === "string" && pattern.test(value);
  const username = (value) => typeof value === "string" && value.trim().length >= 3 && value.length <= 254 &&
    !/[\u0000-\u001f\u007f]/.test(value);
  const password = (value) => typeof value === "string" && value.length >= 1 && value.length <= 256;
  switch (message.type) {
    case "casaui/digi/list":
      return exactly(["type"]);
    case "casaui/digi/sign_in":
      // Exactly { type, username, password }, with subentry_id to renew that account's session.
      return exactly(["type", "username", "password"], ["subentry_id"]) && username(message.username) &&
        password(message.password) && (message.subentry_id === undefined || text(message.subentry_id, DIGI_SUBENTRY_ID));
    case "casaui/digi/send_code":
      // Exactly { type, login_id, method }.
      return exactly(["type", "login_id", "method"]) && text(message.login_id, DIGI_LOGIN_ID) && text(message.method, DIGI_CHOICE);
    case "casaui/digi/verify":
      // Exactly { type, login_id, code }: the code DIGI sent.
      return exactly(["type", "login_id", "code"]) && text(message.login_id, DIGI_LOGIN_ID) && text(message.code, DIGI_CODE);
    case "casaui/digi/address":
      // Exactly { type, login_id, address }.
      return exactly(["type", "login_id", "address"]) && text(message.login_id, DIGI_LOGIN_ID) && text(message.address, DIGI_CHOICE);
    case "casaui/digi/remove":
      // Exactly { type, subentry_id }.
      return exactly(["type", "subentry_id"]) && text(message.subentry_id, DIGI_SUBENTRY_ID);
    default:
      return false;
  }
};
// The cars and their papers' dates (casaui/vehicles/*, custom_components/casaui/vehicles.py),
// administrators only on the integration's side.
const VEHICLE_ID = /^[a-f0-9]{8}$/;
const VEHICLE_KINDS = ["rovinieta", "rca", "itp", "casco", "trusa", "extinctor"];
const isValidVehiclesMessage = (message) => {
  const exactly = (value, keys, optional = []) => Object.keys(value).every((key) => keys.includes(key) || optional.includes(key)) &&
    keys.every((key) => key in value);
  const text = (value, max) => typeof value === "string" && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
  const documents = (value) => isRecord(value) && Object.entries(value).every(([kind, item]) =>
    VEHICLE_KINDS.includes(kind) && isRecord(item) && exactly(item, ["expires"], ["note"]) &&
    (item.expires === null || (typeof item.expires === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.expires))) &&
    (item.note === undefined || text(item.note, 120)));
  switch (message.type) {
    case "casaui/vehicles/list":
      return exactly(message, ["type"]);
    case "casaui/vehicles/save":
      // Exactly { type, name, plate, vin, reminders, documents }, with vehicle_id to replace that car.
      return exactly(message, ["type", "name", "plate", "vin", "reminders", "documents"], ["vehicle_id"]) &&
        (message.vehicle_id === undefined || (typeof message.vehicle_id === "string" && VEHICLE_ID.test(message.vehicle_id))) &&
        text(message.name, 40) && typeof message.plate === "string" && message.plate.trim().length >= 2 && text(message.plate, 16) &&
        text(message.vin, 17) && typeof message.reminders === "boolean" && documents(message.documents);
    case "casaui/vehicles/remove":
      // Exactly { type, vehicle_id }.
      return exactly(message, ["type", "vehicle_id"]) && typeof message.vehicle_id === "string" && VEHICLE_ID.test(message.vehicle_id);
    default:
      return false;
  }
};
// The calendars' events, and adding, changing, deleting one (casaui/calendar/*,
// custom_components/casaui/calendar_ws.py). The integration checks who may read
// or change each calendar.
const CALENDAR_ENTITY_ID = /^calendar\.[a-z0-9_]{1,200}$/;
const isValidCalendarMessage = (message) => {
  const only = (value, required, optional = []) =>
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key)) && required.every((key) => key in value);
  const text = (value, min, max) => typeof value === "string" && value.length >= min && value.length <= max;
  const entity = (value) => typeof value === "string" && CALENDAR_ENTITY_ID.test(value);
  const when = (value) => text(value, 10, 40);
  const event = (value) => isRecord(value) && only(value, ["summary", "start", "end", "all_day"], ["location", "description"]) &&
    typeof value.summary === "string" && value.summary.trim().length >= 1 && value.summary.length <= 255 &&
    when(value.start) && when(value.end) && typeof value.all_day === "boolean" &&
    (value.location === undefined || text(value.location, 0, 255)) &&
    (value.description === undefined || text(value.description, 0, 4000));
  const ref = () => entity(message.entity_id) && text(message.uid, 1, 512) &&
    (message.recurrence_id === undefined || text(message.recurrence_id, 1, 64)) &&
    (message.scope === "this" || message.scope === "series") &&
    (message.original_start === undefined || when(message.original_start));
  switch (message.type) {
    case "casaui/calendar/events":
      // Exactly { type, entity_ids, start, end }: up to 30 calendars.
      return only(message, ["type", "entity_ids", "start", "end"]) && Array.isArray(message.entity_ids) &&
        message.entity_ids.length >= 1 && message.entity_ids.length <= 30 && message.entity_ids.every(entity) &&
        when(message.start) && when(message.end);
    case "casaui/calendar/event/create":
      // Exactly { type, entity_id, event }.
      return only(message, ["type", "entity_id", "event"]) && entity(message.entity_id) && event(message.event);
    case "casaui/calendar/event/update":
      // Exactly { type, entity_id, uid, scope, event }, with recurrence_id and original_start when known.
      return only(message, ["type", "entity_id", "uid", "scope", "event"], ["recurrence_id", "original_start"]) && ref() &&
        event(message.event);
    case "casaui/places/search":
      // Exactly { type, query }, with a two-letter language: the text typed in an event's location.
      return only(message, ["type", "query"], ["language"]) && typeof message.query === "string" &&
        message.query.trim().length >= 2 && message.query.length <= 120 &&
        (message.language === undefined || (typeof message.language === "string" && /^[a-z]{2}$/.test(message.language)));
    case "casaui/calendar/event/delete":
      // Exactly { type, entity_id, uid, scope }, with recurrence_id and original_start when known.
      return only(message, ["type", "entity_id", "uid", "scope"], ["recurrence_id", "original_start"]) && ref();
    default:
      return false;
  }
};
const isValidWsMessage = (message) => {
  if (!isRecord(message) || typeof message.type !== "string" || !ALLOWED_WS_TYPES.has(message.type)) return false;
  if (message.type.startsWith("casaui/ha/")) return isValidHaAdminMessage(message);
  if (message.type.startsWith("casaui/ebloc/")) return isValidEblocMessage(message);
  if (message.type.startsWith("casaui/digi/")) return isValidDigiMessage(message);
  if (message.type.startsWith("casaui/vehicles/")) return isValidVehiclesMessage(message);
  if (message.type.startsWith("casaui/calendar/") || message.type === "casaui/places/search") return isValidCalendarMessage(message);
  if (HA_COLLECTION_WS_TYPES.includes(message.type)) return isValidHaCollectionMessage(message);
  if (message.type.startsWith("casaui/music/")) return isValidMusicMessage(message);
  if (message.type.startsWith("casaui/device/")) return isValidDeviceMessage(message);
  if (message.type === "config/entity_registry/remove") {
    return hasOnlyKeys(message, ["type", "entity_id"]) && typeof message.entity_id === "string" &&
      /^[a-z0-9_]+\.[a-z0-9_]+$/.test(message.entity_id);
  }
  if (message.type === "frontend/get_system_data") {
    // Exactly { type, key } for the dashboard reset marker.
    return message.key === DASHBOARD_RESET_MARKER_KEY && hasOnlyKeys(message, ["type", "key"]);
  }
  if (message.type === "frontend/set_system_data") {
    // Exactly { type, key, value }: a reset marker, or null to remove it.
    return message.key === DASHBOARD_RESET_MARKER_KEY && hasOnlyKeys(message, ["type", "key", "value"]) &&
      "value" in message && (message.value === null || isValidDashboardResetMarker(message.value));
  }
  if (message.type === "config_entries/get" || message.type === "zha/devices") {
    // Exactly { type }: the whole list, no filter, nothing that writes.
    return hasOnlyKeys(message, ["type"]);
  }
  if (ENERGY_WS_TYPES.has(message.type)) {
    // Read-only: energy/get_prefs and energy/info exactly { type },
    // recorder/list_statistic_ids { type } or { type, statistic_type }, and
    // recorder/statistics_during_period in the query shape above.
    return isValidEnergyMessage(message);
  }
  if (message.type === "frontend/get_user_data") {
    // Exactly { type, key } for Casa UI's own key.
    if (message.key === CASA_UI_SHELL_USER_DATA_KEY) return hasOnlyKeys(message, ["type", "key"]);
    if (message.key === CASA_UI_PREFERENCES_USER_DATA_KEY) return hasOnlyKeys(message, ["type", "key"]);
    return message.key === FRONTEND_CORE_USER_DATA_KEY;
  }
  if (message.type === "frontend/set_user_data") {
    // Exactly { type, key, value } with value exactly { hide_sidebar: boolean }.
    if (message.key === CASA_UI_SHELL_USER_DATA_KEY) {
      return hasOnlyKeys(message, ["type", "key", "value"]) && isValidCasaUiShellUserData(message.value);
    }
    if (message.key === CASA_UI_PREFERENCES_USER_DATA_KEY) {
      return hasOnlyKeys(message, ["type", "key", "value"]) && isValidAccountPreferences(message.value);
    }
    return message.key === FRONTEND_CORE_USER_DATA_KEY && isValidCoreUserData(message.value);
  }
  if (message.type === "auth/sign_path") {
    // Exactly { type, path } with the signaling path or one radio station's
    // relay: no other path can be signed and no custom expiry can be requested.
    return typeof message.path === "string" &&
      (message.path === WEBRTC_SIGNALING_PATH || RADIO_STREAM_PATH.test(message.path)) &&
      Object.keys(message).every((key) => key === "type" || key === "path");
  }
  if (message.type === "casaui/radio/favorite") {
    // Exactly { type, uri, favorite }: one library station, on or off.
    return typeof message.uri === "string" && LIBRARY_RADIO_URI.test(message.uri) &&
      typeof message.favorite === "boolean" &&
      Object.keys(message).every((key) => key === "type" || key === "uri" || key === "favorite");
  }
  if (message.type === "casaui/tv/session") {
    // Exactly { type } or { type, session }: a new relay session or a renewal.
    return (message.session === undefined || (typeof message.session === "string" && TV_SESSION_ID.test(message.session))) &&
      Object.keys(message).every((key) => key === "type" || key === "session");
  }
  if (message.type === "casaui/entity/last_reported") {
    // Exactly { type, entity_ids }: 1 to 50 distinct entity ids, read-only.
    const ids = message.entity_ids;
    return hasOnlyKeys(message, ["type", "entity_ids"]) && Array.isArray(ids) &&
      ids.length >= 1 && ids.length <= 50 && new Set(ids).size === ids.length &&
      ids.every((id) => typeof id === "string" && id.length <= 255 && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(id));
  }
  if (message.type === "casaui/consumables/replaced" || message.type === "casaui/consumables/forget") {
    // Exactly { type, device_id, consumable_id }, with an optional time (one
    // Date.parse reads) or undo when saying it was replaced. The integration
    // lets anyone who may control the house say so, administrators forget.
    if (typeof message.device_id !== "string" || !CONSUMABLE_DEVICE_ID.test(message.device_id)) return false;
    if (typeof message.consumable_id !== "string" || !CONSUMABLE_ID.test(message.consumable_id)) return false;
    if (message.type === "casaui/consumables/forget") return hasOnlyKeys(message, ["type", "device_id", "consumable_id"]);
    return hasOnlyKeys(message, ["type", "device_id", "consumable_id", "at", "undo"]) &&
      (message.at === undefined || (typeof message.at === "string" && message.at.length <= 40 && Number.isFinite(Date.parse(message.at)))) &&
      (message.undo === undefined || typeof message.undo === "boolean");
  }
  if (message.type === "casaui/config/get") {
    // Exactly { type, document }, for one of the three shared documents.
    return SHARED_DOCUMENTS.has(message.document) && hasOnlyKeys(message, ["type", "document"]);
  }
  if (message.type === "casaui/config/set") {
    // Exactly { type, document, value, expected_fingerprint }: a whole document
    // of that kind (or null to clear it) and the fingerprint it was based on.
    return isValidSharedDocumentWrite(message);
  }
  if (message.type === "casaui/client_log/report") {
    // Exactly { type, reports }: 1-20 client error reports of the shape above.
    return hasOnlyKeys(message, ["type", "reports"]) && Array.isArray(message.reports) &&
      message.reports.length >= 1 && message.reports.length <= CLIENT_LOG_MAX_REPORTS &&
      message.reports.every(isValidClientLogReport);
  }
  if (message.type === "casaui/client_log/list") {
    // Exactly { type }; the integration answers administrators only.
    return hasOnlyKeys(message, ["type"]);
  }
  if (message.type === "casaui/modes/get") {
    // Exactly { type }.
    return hasOnlyKeys(message, ["type"]);
  }
  if (message.type === "casaui/modes/set") {
    // Exactly { type, modes, expected_fingerprint }: every mode of the stored
    // shape; the integration takes it from administrators only.
    return houseModeExactKeys(message, ["type", "modes", "expected_fingerprint"]) &&
      typeof message.expected_fingerprint === "string" && SHARED_DOCUMENT_FINGERPRINT.test(message.expected_fingerprint) &&
      isValidHouseModes(message.modes);
  }
  if (message.type === "casaui/modes/activate") {
    // Exactly { type, mode_id }.
    return houseModeExactKeys(message, ["type", "mode_id"]) &&
      typeof message.mode_id === "string" && HOUSE_MODE_ID.test(message.mode_id);
  }
  if (message.type === "casaui/notifications/get" || message.type === "casaui/notifications/history" ||
    message.type === "casaui/notifications/summary") {
    // Exactly { type }. The summary is every member's read-only view; the
    // integration answers the other two to administrators only.
    return hasOnlyKeys(message, ["type"]);
  }
  if (message.type === "casaui/notifications/set") {
    // Exactly { type, value, expected_fingerprint }: the whole rules document
    // and the fingerprint it was based on (null: there was none).
    return isValidNotificationsWrite(message);
  }
  if (message.type === "casaui/notifications/test") {
    // Exactly { type, recipient }: one person or one companion app device.
    return hasOnlyKeys(message, ["type", "recipient"]) &&
      typeof message.recipient === "string" && NOTIFICATION_RECIPIENT.test(message.recipient);
  }
  if (message.type === "casaui/notifications/item") {
    // Exactly { type, notification_id }: one notification's own page.
    return hasOnlyKeys(message, ["type", "notification_id"]) &&
      typeof message.notification_id === "string" && /^[0-9a-f]{16}$/.test(message.notification_id);
  }
  if (message.type === "casaui/notifications/act") {
    // Exactly { type, action_id }: one of Casa UI's own notification buttons.
    return hasOnlyKeys(message, ["type", "action_id"]) &&
      typeof message.action_id === "string" && /^CASAUI_[A-Za-z0-9_]{1,150}$/.test(message.action_id);
  }
  if (message.type === "casaui/push/key") {
    // Exactly { type, endpoint? }: the integration's application server key.
    return hasOnlyKeys(message, ["type", "endpoint"]) &&
      (message.endpoint === undefined || isPushEndpoint(message.endpoint));
  }
  if (message.type === "casaui/push/subscribe") {
    // Exactly { type, endpoint, p256dh, auth, label? }: this browser's own subscription.
    return hasOnlyKeys(message, ["type", "endpoint", "p256dh", "auth", "label"]) &&
      isPushEndpoint(message.endpoint) &&
      typeof message.p256dh === "string" && PUSH_KEY.test(message.p256dh) &&
      typeof message.auth === "string" && PUSH_KEY.test(message.auth) &&
      (message.label === undefined || (typeof message.label === "string" && message.label.length <= 200));
  }
  if (message.type === "casaui/push/unsubscribe" || message.type === "casaui/push/test") {
    // Exactly { type, endpoint }.
    return hasOnlyKeys(message, ["type", "endpoint"]) && isPushEndpoint(message.endpoint);
  }
  return message.type !== "call_service" ||
    isValidService(message.domain, message.service, message.service_data ?? {});
};
// The id carries no "/", "." or "%", so the path cannot leave the automation
// config route: no sibling config/* endpoint and no traversal are reachable.
const isValidRestPath = (path) => {
  if (typeof path !== "string" || path.length > 200) return false;
  if (!path.startsWith(REST_AUTOMATION_CONFIG_PREFIX)) return false;
  return REST_CONFIG_ID.test(path.slice(REST_AUTOMATION_CONFIG_PREFIX.length));
};
// hass.callApi rejects with { error, status_code, body }, not with an Error, so
// the reason a write was refused would otherwise be lost on the way back.
const restErrorMessage = (error) => {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (isRecord(error)) {
    const body = isRecord(error.body) ? error.body : null;
    if (body && typeof body.message === "string" && body.message.trim()) return body.message.trim();
    if (Number.isFinite(error.status_code)) return `HTTP ${error.status_code}`;
    if (typeof error.error === "string" && error.error.trim()) return error.error.trim();
  }
  return "The Home Assistant REST request failed.";
};
// A websocket command rejects with Home Assistant's { code, message }, not with
// an Error. The message ("Unknown command.", "Unauthorized") is what tells the
// dashboard an older integration from a refusal, so it is passed on.
const wsErrorMessage = (error) => {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (isRecord(error) && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  return "The Home Assistant API request failed.";
};
const isValidRestRequest = (method, path, data) => {
  if (typeof method !== "string" || !REST_METHODS.has(method)) return false;
  if (!isValidRestPath(path)) return false;
  if (method !== "POST") return data === undefined || data === null;
  if (!isRecord(data)) return false;
  try {
    const encoded = JSON.stringify(data);
    return typeof encoded === "string" && encoded.length <= REST_MAX_PAYLOAD_CHARS;
  } catch {
    return false;
  }
};

class HaDashboardBuilderPanel extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._panel = null;
    this._route = null;
    this._iframe = null;
    this._lastStates = {};
    this._areas = null;
    this._lastAreasSource = null;
    this._lastContextKey = "";
    this._batchTimer = null;
    this._registryConnection = null;
    this._registryUnsubscribes = [];
    this._registryEvents = new Set();
    this._registryTimer = null;
    this._homeAssistantManifest = undefined;
    this._onMessage = this._onMessage.bind(this);
  }

  set hass(hass) {
    this._hass = hass;
    this._syncToIframe();
  }

  set panel(panel) {
    this._panel = panel;
    this._render();
    if (this.isConnected) this._useAppManifest(true);
  }

  // Home Assistant sets this for every URL below the panel, so /casaui/bebe
  // arrives here as { prefix: "/casaui", path: "/bebe" }.
  set route(route) {
    this._route = route;
    this._postRoute();
  }

  connectedCallback() {
    this.style.display = "block";
    this.style.width = "100%";
    this.style.height = "100vh";
    window.addEventListener("message", this._onMessage);
    this._render();
    this._useAppManifest(true);
  }

  disconnectedCallback() {
    this._useAppManifest(false);
    window.removeEventListener("message", this._onMessage);
    if (this._batchTimer) {
      clearTimeout(this._batchTimer);
      this._batchTimer = null;
    }
    this._unsubscribeRegistryEvents();
  }

  // Subscribes to REGISTRY_EVENT_TYPES once per Home Assistant connection. The
  // websocket library renews the subscriptions itself after a reconnect.
  async _subscribeRegistryEvents() {
    const connection = this._hass?.connection;
    if (!connection || typeof connection.subscribeEvents !== "function") return;
    if (this._registryConnection === connection) return;
    this._unsubscribeRegistryEvents();
    this._registryConnection = connection;
    const unsubscribes = [];
    this._registryUnsubscribes = unsubscribes;
    for (const eventType of REGISTRY_EVENT_TYPES) {
      try {
        const unsubscribe = await connection.subscribeEvents(() => this._queueRegistryEvent(eventType), eventType);
        if (this._registryUnsubscribes !== unsubscribes) {
          void Promise.resolve().then(() => unsubscribe()).catch(() => undefined);
          return;
        }
        unsubscribes.push(unsubscribe);
      } catch {
        // Not allowed for this user or not known to this Home Assistant: the
        // app keeps what it loaded.
      }
    }
  }

  _unsubscribeRegistryEvents() {
    for (const unsubscribe of this._registryUnsubscribes) {
      void Promise.resolve().then(() => unsubscribe()).catch(() => undefined);
    }
    this._registryUnsubscribes = [];
    this._registryConnection = null;
    this._registryEvents.clear();
    if (this._registryTimer) {
      clearTimeout(this._registryTimer);
      this._registryTimer = null;
    }
  }

  _queueRegistryEvent(eventType) {
    if (!REGISTRY_EVENT_TYPES.includes(eventType)) return;
    this._registryEvents.add(eventType);
    if (this._registryTimer) return;
    this._registryTimer = setTimeout(() => {
      this._registryTimer = null;
      const eventTypes = [...this._registryEvents];
      this._registryEvents.clear();
      if (eventTypes.length > 0) this._postToIframe({ type: "ha-panel-registry-updated", eventTypes });
    }, REGISTRY_EVENT_BATCH_MS);
  }

  // While Casa UI is the page shown, the browser's "install this site" installs
  // Casa UI (its name, its icon, opening on this panel) instead of Home
  // Assistant: the page's manifest link points at Casa UI's own manifest, and
  // goes back to Home Assistant's when the panel leaves. Signing in, the
  // connection and everything else stay Home Assistant's, as in a tab.
  _useAppManifest(on) {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return;
    if (on) {
      const appUrl = this._panel?.config?.app_url;
      if (!appUrl || this._homeAssistantManifest !== undefined) return;
      const manifest = new URL("app-manifest.json", new URL(appUrl, window.location.origin));
      if (manifest.origin !== window.location.origin) return;
      this._homeAssistantManifest = link.getAttribute("href");
      link.setAttribute("href", manifest.pathname);
    } else if (this._homeAssistantManifest !== undefined) {
      if (this._homeAssistantManifest === null) link.removeAttribute("href");
      else link.setAttribute("href", this._homeAssistantManifest);
      this._homeAssistantManifest = undefined;
    }
  }

  _render() {
    if (this._iframe) return;

    const appUrl = new URL(this._panel?.config?.app_url || "/local/dashboard/index.html", window.location.origin);
    if (appUrl.origin !== window.location.origin) throw new Error("The Casa UI panel must be served from the same origin.");
    this._iframe = document.createElement("iframe");
    this._iframe.id = "ha-dashboard-frame";
    this._iframe.src = appUrl.toString();
    this._iframe.style.cssText = "width:100%;height:100%;border:none;display:block";
    // The TV and camera views go fullscreen, play DRM-protected streams and
    // use picture-in-picture from inside this frame.
    this._iframe.setAttribute("allow", "fullscreen; encrypted-media; autoplay; picture-in-picture");
    this._iframe.setAttribute("allowfullscreen", "");
    this.replaceChildren(this._iframe);
    this._iframe.addEventListener("load", () => {
      this._postContext();
      this._postRoute();
      void this._postSnapshot();
    });
  }

  _postRoute() {
    const path = this._route?.path;
    this._postToIframe({
      type: "ha-panel-route",
      path: typeof path === "string" && PANEL_ROUTE_PATH.test(path) ? path : "",
    });
  }

  _clearRoute() {
    const prefix = this._route?.prefix;
    const path = this._route?.path;
    if (typeof prefix !== "string" || !/^\/[a-z0-9_-]{1,64}$/.test(prefix)) return;
    if (typeof path !== "string" || !PANEL_ROUTE_PATH.test(path)) return;
    // Home Assistant's own window: the page itself, or the one around the
    // iframe it creates for an embedded panel (same origin).
    let main = window;
    try {
      if (window.parent !== window && window.parent.location.origin === window.location.origin) main = window.parent;
    } catch {
      main = window;
    }
    if (main.location.pathname !== `${prefix}${path}`) return;
    // As Home Assistant's navigate(path, { replace: true }) does.
    main.history.replaceState(main.history.state, "", prefix);
    main.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: true } }));
  }

  _postToIframe(payload) {
    if (!this._iframe?.contentWindow) return;
    this._iframe.contentWindow.postMessage(payload, window.location.origin);
  }

  // Whether Home Assistant's own websocket is up. While it is down, calls
  // are queued by the frontend and would run long after the dashboard gave up.
  _haConnected() {
    return this._hass?.connected !== false;
  }

  // hass.locale.language is the browser's language while the user's profile
  // is left on "default"; the app prefers the profile choice, then the server
  // language, so it matches how the household set up Home Assistant.
  _panelLocale() {
    if (!this._hass) return null;
    return {
      ...(this._hass.locale ?? {}),
      selected_language: this._hass.selectedLanguage ?? null,
      server_language: this._hass.config?.language ?? null,
    };
  }

  _postContext(force = true) {
    if (!this._hass) return;
    const connected = this._haConnected();
    const locale = this._panelLocale();
    const key = `${connected}|${JSON.stringify(locale)}`;
    if (!force && key === this._lastContextKey) return;
    this._lastContextKey = key;
    this._postToIframe({
      type: "ha-panel-context",
      hassUrl: window.location.origin,
      locale,
      connected,
      bridgeProtocolVersion: PANEL_BRIDGE_PROTOCOL_VERSION,
      capabilities: PANEL_BRIDGE_CAPABILITIES,
    });
  }

  // hass.areas (recent Home Assistant) follows renames and deletions live;
  // older versions fall back to one registry call, cached.
  _currentAreas() {
    const live = this._hass?.areas;
    return live && typeof live === "object" ? Object.values(live) : null;
  }

  async _loadAreas() {
    if (!this._hass) return [];
    if (Array.isArray(this._areas)) return this._areas;
    try {
      if (typeof this._hass.callWS === "function") {
        this._areas = await this._hass.callWS({ type: "config/area_registry/list" });
      } else if (this._hass.connection?.sendMessagePromise) {
        this._areas = await this._hass.connection.sendMessagePromise({
          type: "config/area_registry/list",
        });
      } else {
        this._areas = [];
      }
    } catch {
      this._areas = [];
    }
    return this._areas;
  }

  async _postSnapshot() {
    if (!this._hass) return;
    const areas = this._currentAreas() ?? await this._loadAreas();
    this._lastAreasSource = this._hass.areas ?? null;
    this._postToIframe({
      type: "ha-panel-snapshot",
      hassUrl: window.location.origin,
      locale: this._panelLocale(),
      connected: this._haConnected(),
      bridgeProtocolVersion: PANEL_BRIDGE_PROTOCOL_VERSION,
      capabilities: PANEL_BRIDGE_CAPABILITIES,
      states: this._hass.states ?? {},
      areas,
    });
    this._lastStates = this._hass.states ?? {};
  }

  _syncToIframe() {
    if (!this._hass || !this._iframe?.contentWindow) return;

    this._postContext(false);

    if (this._hass.areas && this._hass.areas !== this._lastAreasSource) {
      this._lastAreasSource = this._hass.areas;
      this._postToIframe({ type: "ha-panel-areas", areas: this._currentAreas() ?? [] });
    }

    // Gathered for a moment, then compared with what the app last received.
    if (this._batchTimer) return;
    this._batchTimer = setTimeout(() => {
      this._batchTimer = null;
      this._flushStates();
    }, STATE_BATCH_MS);
  }

  _flushStates() {
    if (!this._hass || !this._iframe?.contentWindow) return;

    const currentStates = this._hass.states ?? {};
    const previousStates = this._lastStates ?? {};
    const currentIds = new Set(Object.keys(currentStates));
    const previousIds = Object.keys(previousStates);

    const changedIds = [];
    for (const entityId of currentIds) {
      if (previousStates[entityId] !== currentStates[entityId]) {
        changedIds.push(entityId);
      }
    }
    for (const entityId of previousIds) {
      if (!currentIds.has(entityId)) {
        changedIds.push(entityId);
      }
    }

    if (changedIds.length === 0) return;

    if (changedIds.length > 120) {
      void this._postSnapshot();
      return;
    }

    this._postToIframe({
      type: "ha-panel-states-changed",
      changes: changedIds.map((entityId) => ({ entityId, state: currentStates[entityId] ?? null })),
    });
    this._lastStates = currentStates;
  }

  async _onMessage(event) {
    if (event.origin !== window.location.origin) return;
    if (event.source !== this._iframe?.contentWindow) return;
    const payload = event.data;
    if (!payload || typeof payload !== "object") return;

    if (payload.type === "ha-panel-ready" || payload.type === "ha-panel-request-sync") {
      this._postContext();
      await this._postSnapshot();
      return;
    }

    if (payload.type === "ha-panel-request-route") {
      this._postRoute();
      return;
    }

    // The app opened the page of a deep link (a push notification's /casaui/ebloc):
    // Home Assistant's address goes back to the panel's own, so the next
    // notification to the same page is a new address and opens it again.
    if (payload.type === "ha-panel-route-consumed") {
      this._clearRoute();
      return;
    }

    // The app wants to hear when a registry changes (protocol 7).
    if (payload.type === "ha-panel-subscribe-registry-events") {
      await this._subscribeRegistryEvents();
      return;
    }

    // The app's heartbeat: a small answer, not the whole state map.
    if (payload.type === "ha-panel-ping") {
      this._postToIframe({ type: "ha-panel-pong", connected: this._haConnected() });
      return;
    }

    if (payload.type === "ha-panel-call-service") {
      const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
      try {
        if (!REQUEST_ID.test(requestId) || !isValidService(payload.domain, payload.service, payload.serviceData ?? {})) {
          throw new Error("Service request not allowed.");
        }
        if (!this._hass?.callService) {
          throw new Error("Home Assistant callService is not available.");
        }
        // No notification from Home Assistant itself (its fifth argument): the
        // dashboard says what failed in its own words, not as a raw error.
        await this._hass.callService(payload.domain, payload.service, payload.serviceData ?? {}, undefined, false);
        this._postToIframe({ type: "ha-panel-call-service-result", requestId, ok: true });
      } catch (error) {
        this._postToIframe({
          type: "ha-panel-call-service-result",
          requestId,
          ok: false,
          error: error instanceof Error ? error.message : "The Home Assistant service call failed.",
        });
      }
      return;
    }

    if (payload.type === "ha-panel-call-api") {
      const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
      try {
        const message = payload.message;
        if (!REQUEST_ID.test(requestId) || !isValidWsMessage(message)) {
          throw new Error("call-api message not allowed.");
        }
        let result;
        if (this._hass?.connection?.sendMessagePromise) {
          result = await this._hass.connection.sendMessagePromise(message);
        } else if (typeof this._hass?.callWS === "function") {
          result = await this._hass.callWS(message);
        } else {
          throw new Error("The Home Assistant websocket API channel is not available.");
        }
        this._postToIframe({
          type: "ha-panel-call-api-result",
          requestId,
          ok: true,
          result,
        });
      } catch (error) {
        this._postToIframe({
          type: "ha-panel-call-api-result",
          requestId,
          ok: false,
          error: wsErrorMessage(error),
        });
      }
      return;
    }

    if (payload.type === "ha-panel-call-rest") {
      const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
      try {
        if (!REQUEST_ID.test(requestId) || !isValidRestRequest(payload.method, payload.path, payload.data)) {
          throw new Error("call-rest request not allowed.");
        }
        if (typeof this._hass?.callApi !== "function") {
          throw new Error("The Home Assistant REST API channel is not available.");
        }
        // Home Assistant answers with 401/403 on its own when the session is not
        // an administrator: this view is @require_admin on every method.
        const result = payload.method === "POST"
          ? await this._hass.callApi(payload.method, payload.path, payload.data)
          : await this._hass.callApi(payload.method, payload.path);
        this._postToIframe({
          type: "ha-panel-call-rest-result",
          requestId,
          ok: true,
          result: result ?? null,
        });
      } catch (error) {
        this._postToIframe({
          type: "ha-panel-call-rest-result",
          requestId,
          ok: false,
          error: restErrorMessage(error),
        });
      }
    }
  }
}

customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);
```

## Message protocol

- Parent -> iframe:
  - `ha-panel-context`
  - `ha-panel-snapshot`
  - `ha-panel-state-changed`
  - `ha-panel-call-service-result`
  - `ha-panel-call-api-result`
  - `ha-panel-call-rest-result`
  - `ha-panel-route`
  - `ha-panel-registry-updated`
- Iframe -> parent:
  - `ha-panel-ready`
  - `ha-panel-request-sync`
  - `ha-panel-call-service`
  - `ha-panel-call-api`
  - `ha-panel-call-rest`
  - `ha-panel-request-route`
  - `ha-panel-route-consumed`
  - `ha-panel-subscribe-registry-events`

The bridge accepts messages only from the `contentWindow` of the iframe and from the same origin, and validates request ID, domain, service, payload and an allowlist of the WebSocket types actually used.

## The REST channel

`ha-panel-call-api` carries WebSocket commands. Automation CRUD is not one of them: `homeassistant/components/config/automation.py` registers only an `EditIdBasedConfigView`, a REST view, and there is no WebSocket equivalent. `ha-panel-call-rest` is the narrow channel for that one case, and it permits nothing else:

- `GET`, `POST` and `DELETE` on `config/automation/config/<id>`, where `<id>` matches `^[A-Za-z0-9_-]{1,128}$`. No other path is reachable: the prefix is compared literally and the id accepts no `/`, `.` or `%`, so neither a sibling `config/*` endpoint nor a traversal can be expressed.
- A body only on `POST`, only a plain object, only if `JSON.stringify` succeeds on it and produces at most 64 KiB. `GET` and `DELETE` must carry no body at all.
- The same origin check, source check and `REQUEST_ID` discipline as the other two channels.

Home Assistant remains the authority on who may write: every method of that view is `@require_admin`. The dashboard refuses the same requests on its own side before sending them, so a non-administrator is stopped twice.

Because this channel is new, the parent advertises `automation_config` in `capabilities` and raises `bridgeProtocolVersion` to 3. A dashboard talking to an older panel file sees the capability missing and says so, instead of timing out on every save. Identity and roles are not accepted from the parent payload: the dashboard requests them with `auth/current_user`, leaving Home Assistant the final authority. Timeouts and request/response correlation remain mandatory even if the browser and the parent are controlled by the same user.

## Signing the WebRTC camera socket

The live camera view plays the baby monitor through the same player as the Lovelace page: the WebRTC Camera integration's `webrtc-camera` element, wrapped by `/local/bebe-live-card.js`. That player opens `/api/webrtc/ws`, which only accepts a signed URL, and it gets one with `auth/sign_path`.

`auth/sign_path` is therefore on the websocket allow-list with one rule: the message must be exactly `{ type: "auth/sign_path", path: "/api/webrtc/ws" }`. Any other path, and any extra key such as a custom `expires`, is refused, so the dashboard cannot obtain a signed link to anything else in Home Assistant. The signature Home Assistant returns is short-lived and bound to the current user, as it is for every Lovelace camera card.

The parent advertises `webrtc_signing` and raises `bridgeProtocolVersion` to 4. With an older panel file the camera view says the bridge needs updating instead of waiting on a socket that will never be signed.

## Radio

The Radio page (`/media?tab=radio`, with a short shelf on the Media page) plays the stations of the Music Assistant library. On a Music Assistant player it calls `music_assistant.play_media` through `call_service`, which needs nothing new. On the device showing the dashboard it plays the station in an `<audio>` element through the Casa UI integration, which adds two things:

- `casaui/radio/stations`, a websocket command that lists the library radios (name, `library://radio/<id>`, logo, favourite);
- `casaui/radio/favorite`, a websocket command that adds one library radio to Music Assistant's favourites or takes it out (`{ uri, favorite }`). The parent passes it only as exactly `{ type, uri, favorite }`, with `uri` matching `^library://radio/\d{1,9}$` and `favorite` a boolean, and the integration checks the same again. An older panel file refuses it, and the dashboard then says the favourite could not be saved;
- `/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F<id>`, which relays that one station's stream. It resolves the address itself from Music Assistant (Radio Browser, SomaFM or a manual URL) and never fetches a URL given by the browser. Most Romanian stations stream over plain http, which a browser will not play inside the https dashboard; the relay also accepts the "ICY 200 OK" answer of old Shoutcast servers.

An `<audio>` element cannot send the Home Assistant token, so the relay is opened with a signed path, as the camera socket is. `auth/sign_path` therefore also accepts exactly that path shape (`^/api/casaui/radio/stream\?uri=library%3A%2F%2Fradio%2F\d{1,9}$`) and nothing else. The parent advertises `radio_stream` and raises `bridgeProtocolVersion` to 5; with an older panel file the dashboard offers only the Music Assistant players.

## TV

The TV section of the Media page plays the channels of the DigiTV add-on on the Home Assistant host. The add-on answers on the home network only and wants an access token, so the page never talks to it: the Casa UI integration relays it, and the add-on's token stays inside Home Assistant. The integration adds two things:

- `casaui/tv/session`, a websocket command any signed-in user may send. It finds the add-on through the Supervisor and answers `{ available: true, prefix: "/api/casaui/tv/<session>", media_prefix: "/api/casaui/tv/<media id>", expires_at }` or `{ available: false, reason }`, with `reason` one of `not_installed`, `stopped` or `unreachable`. Sending the current `session` back renews it for another 12 hours instead of starting a new one. The parent passes it only as exactly `{ type }` or `{ type, session }`, with `session` matching `^[A-Za-z0-9_-]{43}$`;
- `/api/casaui/tv/<session>/...`, which relays the add-on's own API for that session and nothing else: the channel list, the guide, a channel's stream links, its DASH manifest and segments, its Widevine licence, and, for the few channels with an official clear stream (Digi 24 and the TVR channels, marked `clear` in the channel list), the add-on's HLS proxy `hls/<slug>/...` (playlists and segments). Every link in those answers is rewritten to lead back through the same session, so Shaka and the video element fetch everything from Home Assistant's own origin and the page's CSP needs no extra origin.

Browsers without Widevine (every browser on iPhone and iPad, where WebKit has FairPlay only) cannot play the Digi DASH channels at all; the TV page detects that, plays the clear channels (natively in Safari's own player, or through Shaka where the browser has Media Source Extensions) and shows the others dimmed with the reason. Nothing is decrypted or worked around. A native `<video src>` shows its address in the page, so that address uses the media id: it reaches `hls/` paths only (public broadcasts), and the session id itself never appears in the DOM.

A `<video>` element and Shaka cannot send the Home Assistant token, so the session id in the path is the credential: 256 random bits, bound to the user who asked for it, kept in memory only (a Home Assistant restart forgets it and the page asks again) and refused once that user is deactivated. No path is signed, so `auth/sign_path` is unchanged. An older panel file refuses the command, and the TV page then says it cannot start through Home Assistant.

## Music library

The Library tab of the Media page (`/media?tab=library`) browses the owner's Music Assistant library and plays it on a Music Assistant player. The Casa UI integration (`custom_components/casaui/music.py`) answers through the Music Assistant client of Home Assistant's own Music Assistant integration; any signed-in user may send these commands, none is administrative:

- `casaui/music/browse` with `{ kind, page }` and optionally `limit` and `favorite` answers `{ kind, favorite, items, page, limit, has_more }`: `kind` is `artists`, `albums`, `playlists`, `tracks`, `radios` or `podcasts`, `page` 0 to 10000, `limit` 1 to 50 (40 by default), in name order, favourites only when `favorite` is true;
- `casaui/music/search` with `{ query }` and optionally `limit` (1 to 25, 12 by default) and `catalog` (true to search the music providers' catalogues, Spotify and the like, as well as the library) answers `{ query, catalog, artists, albums, tracks, playlists, radios, podcasts }`; `query` is 1 to 100 characters without control characters;
- `casaui/music/item` with `{ uri }` and optionally `page` (0 to 1000) and `limit` (1 to 50) answers `{ item, tracks, albums, episodes }`: an album's, a playlist's or an artist's tracks a page at a time as `{ items, page, limit, has_more, total }` (a playlist lists its first 1000), an artist's albums, a podcast's episodes newest first in the same page shape (its newest 1000), and null where the kind has none. A single episode has no page of its own;
- `casaui/music/play` with `{ uris, player, mode }` and optionally `start` plays 1 to 50 distinct items on `player`, a `media_player` entity of the Music Assistant integration, `mode` being `play` (now), `next` or `add` (at the end of the queue). It calls `music_assistant.play_media` with the caller's context, so Home Assistant checks the user's control of the player and Music Assistant plays as the linked user. An episode plays from where it stopped, as Music Assistant does. `start`, a track URI, goes only with one album or playlist and `mode` `play`: the album or playlist plays now from that track on, so the tracks after it follow. `music_assistant.play_media` has no field for that, so the integration calls the Music Assistant client's `player_queues.play_media` with `start_item` after the same checks (control of the player, a Music Assistant player, loaded providers), names the caller the way the action does (the Music Assistant user linked to that Home Assistant user, or the integration's account when none is linked) and adds a logbook entry with the caller's context. The answer then also has `start`;
- `casaui/music/queue` with `{ player }` and optionally `page` and `limit` answers what the player's active queue plays now and what comes next: `{ player, available, state, shuffle, repeat, total, current_index, current, items, page, limit, has_more }`;
- `casaui/music/queue_command` with `{ player, command }` skips to the next or the previous item or clears the queue (`next`, `previous`, `clear`), through `media_player.media_next_track`, `media_player.media_previous_track` and `media_player.clear_playlist` with the caller's context; `autoplay_on` and `autoplay_off` set Music Assistant's "don't stop the music" for the queue;
- `casaui/music/favorite` with `{ uri, favorite }` marks one library item as a Music Assistant favourite or takes the mark off; a provider's item (not a single episode) can be marked, which takes it into the library;
- `casaui/music/library_add` with `{ uri }` adds one provider item (an artist, album, track, playlist, radio or podcast that is not a library item) to the Music Assistant library and answers `{ uri, item }`, the library item it became;
- `casaui/music/played` with `{ uri, played }` marks one podcast episode as played, or as not played (which also forgets where it stopped), through Music Assistant's `music/mark_played` and `music/mark_unplayed`.

When a sensor last reported comes from `casaui/entity/last_reported` (`custom_components/casaui/entity_reports.py`): with `{ entity_ids }`, 1 to 50 distinct entity ids, any signed-in user gets `{ last_reported }`, each entity they may read with the time Home Assistant last heard from it (ISO 8601), a value equal to the last one included. The state stream leaves `last_reported` out, so a battery sensor that wakes and finds the room unchanged looks silent without it.

The device commands (`custom_components/casaui/devices.py`) let a browser that opted in be played on and controlled; any signed-in user may send them, and the shapes are exact:

- `casaui/device/register` with `{ device_id, name }` registers this browser (the id is 32 hexadecimal characters it made itself) or renames it, and answers `{ device_id, name, entity_id, music_player, online, state, title }`;
- `casaui/device/poll` with `{ device_id, state }` waits up to 10 seconds for commands and answers `{ commands }`; `casaui/device/state` with the same fields reports a change at once. `state` holds only `playback`, `volume`, `muted`, `position`, `duration`, `audio`, `visible`, `page`, `battery`, `charging`, `screen`, `app`, `version`, `camera`, `dim`, `locked` and `recovery`;
- `casaui/device/list` answers `{ devices }`;
- `casaui/device/command` with `{ device_id, command }` sends `reload`, `sleep` or `wake` (the screensaver, shown or dismissed; `wake` also ends a black screen), `black` (the page turns black), `dim` (plus `level`, a dark layer of 0 to 90 percent), `lock` (plus `seconds`, 5 to 600, for which the device ignores touches) or `unlock`, `rename` (plus `name`, one line of at most 60 characters, which the device keeps as its own), `camera_on` or `camera_off` (the device's own camera; `camera_on` is answered to administrators only, and obeyed only by a device whose owner allowed it there), `navigate` (plus `route`, a Casa UI route), `recovery` (plus `enabled`, true or false: whether the device reloads itself once Home Assistant answers again after it lost touch) or `message` (plus `text`, one line of at most 300 characters, and optionally `keep: true`, which leaves it on the screen until someone closes it, and `chime: true`, a short sound as it appears). A message is answered with `{ device_id, online, message_id }`: the id the integration gave it, which the device gets with the message;
- `casaui/device/seen` with `{ device_id, message_id }` (`message_id` 16 lowercase hexadecimal characters) says someone tapped "Seen" on the device's last message; `casaui/device/list` then shows it under `last_message` (`{ id, text, from, sent_at, seen_at }`, the times in seconds since 1970);
- `casaui/device/note` with `{ device_id, event, offline_seconds }`, `event` exactly `recovered` and `offline_seconds` a whole number of 0 to 2 592 000, says the device came back by reloading itself after that long without Home Assistant;
- `casaui/device/log` with `{ device_id }` answers `{ device_id, events }`, the device's connection log of the last 14 days: `{ at, kind, cause, seconds }`, `kind` `offline` (with `cause` `restart`, `network`, `hidden`, `reload` or `unknown`) or `online` (with `cause` `recovered` and `seconds` when it reloaded itself);
- `casaui/device/camera_streams` (exactly `{ type }`) lists the go2rtc streams with no source, which a device can publish its camera into, and `casaui/device/camera_set` with `{ device_id, stream }` gives a device one of them (or `null` for none); both are answered to administrators only;
- `casaui/device/camera_offer` with `{ device_id, sdp }` hands the device's WebRTC offer to go2rtc for the stream chosen for it and answers `{ sdp }`; nothing but that stream can be published into;
- `casaui/device/link_music` with `{ device_id }` adds the device's media player to Music Assistant's Home Assistant players;
- `casaui/device/forget` with `{ device_id }` removes a device and its media player; the integration answers only to administrators.

An item is `{ uri, kind, name, version, artists, album, year, duration, favorite, image }`; a podcast also has `publisher`, an episode `date` (`YYYY-MM-DD` or null), `played` and `resume` (the second it continues at, or null). Played and resume are what Music Assistant reports for the account the Home Assistant integration signs in with. A `uri` is `library://<kind>/<id>` for the library or `<provider instance>://<kind>/<id>` for a track of an album or a playlist that is not in the library and for a podcast's episodes, with `kind` one of `artist`, `album`, `track`, `playlist`, `radio`, `podcast` and, from a provider only, `podcast_episode`; the integration also refuses a provider Music Assistant has not loaded and a player that is disabled, of another integration or unknown to Music Assistant. Errors come back as `music_unavailable` (Music Assistant is not set up or not running), `unknown_item`, `unknown_player`, `unauthorized`, `invalid_format` (a `start` that does not go with the rest) or `music_failed`.

Covers: the page's CSP allows images only from Home Assistant's own origin, `data:` and `blob:`. `image` is therefore a path on Home Assistant, `/api/casaui/music/image/<session>/<image id>`, where `<image id>` is the opaque id Music Assistant gives each image (64 hex characters) and `<session>` 256 random bits tied to the user who received the answer, like the TV relay's media id, since an `<img>` cannot send the token. The view serves only ids an answer handed out, fetches them from Music Assistant's own `/imageproxy` at 256 px (or at 512 px when the path ends in `?size=512`, for the one cover a player shows in large; any other `size` is answered 404 and fetches nothing) on the server the Music Assistant integration is connected to and nowhere else, refuses anything that is not a JPEG, PNG, WebP or GIF by its bytes, and keeps at most 5000 ids and 8 MB of covers in memory. Sessions last 12 hours and die with a deactivated user.

The parent passes each command only in exactly the shape above: the known keys, the known kinds, modes and commands, whole numbers in range, 1 to 50 distinct URIs matching `^library://(artist|album|track|playlist|radio|podcast)/\d{1,12}$` or `^<provider>://(artist|album|track|playlist|radio|podcast_episode|podcast)/<id>$` (no control characters, no `..` segment, at most 600 characters), a `media_player.*` entity, for a favourite a library URI only, a `start` track only with one album or playlist played now, and for `played` an episode URI only. The dashboard refuses the same messages on its side. No capability is advertised: with an older parent or integration the commands are refused and the Library tab says the integration needs an update.

## Frontend user data

`frontend/get_user_data` and `frontend/set_user_data` reach three keys of the signed-in user's frontend data and nothing else:

- `core`, the object Home Assistant keeps `default_panel` in, for the setting that opens Casa UI when Home Assistant opens. A write must keep `default_panel` to a panel `url_path` (or leave it out), with field names that look like field names, at most 32 of them and 8 KB of JSON. The object's other fields are read first and written back unchanged;
- `casaui_shell`, Casa UI's own key: the account's choice to hide Home Assistant's sidebar, which every device applies the next time Casa UI opens there (Home Assistant itself keeps the sidebar mode per browser). A read is exactly `{ type, key }`, a write exactly `{ type, key, value }` with `value` exactly `{ hide_sidebar: true }` or `{ hide_sidebar: false }`;
- `casaui_preferences`, Casa UI's own key: the account's look, so every device and address shows Casa UI the same way. A read is exactly `{ type, key }`, a write exactly `{ type, key, value }` with `value` exactly `{ theme, background, look: { weatherScene, weatherGlass, activeTiles }, hidden_menu }`, each one of the values Casa UI offers (`src/services/accountPreferences.ts`).

`theme`, `sidebar`, `language` and every other key stay unreachable, and the dashboard refuses the same messages on its side. No capability is advertised: with an older parent the account preference is neither read nor stored, and the switch still changes the sidebar of the device it is used on.

## Energy statistics

The Consumption page reads how much the house used and what it cost from Home Assistant's own long-term statistics, never from raw history, with four read-only websocket commands, none of which needs an administrator:

- `energy/get_prefs`, exactly `{ type }`: the Energy dashboard's configuration (grid meters with their cost statistics, solar, batteries, individual devices). Home Assistant answers `not_found` ("No prefs") when the Energy dashboard was never set up, and the page then falls back to the plugs configured on it and says so;
- `energy/info`, exactly `{ type }`: which cost sensors Home Assistant created for a price-based grid meter, so the Energy dashboard's own costs can be used when no tariff is set in Casa UI;
- `recorder/list_statistic_ids`, exactly `{ type }` or `{ type, statistic_type }` with `sum` or `mean`: which entities keep long-term statistics, with their unit class, so an energy counter without statistics is not read as one;
- `recorder/statistics_during_period`, exactly `{ type, start_time, statistic_ids, period }` with optional `end_time`, `types` and `units`: `start_time` and `end_time` ISO 8601 moments with `end_time` after `start_time`, 1 to 64 distinct statistic ids (`domain.object` entities or `domain:object` external statistics), `period` one of `5minute`, `hour`, `day`, `week`, `month`, `types` a non-empty subset of `change`, `last_reset`, `max`, `mean`, `min`, `state`, `sum`, and `units` only `energy` (`Wh`, `kWh`, `MWh`) and `power` (`W`, `kW`).

The parent passes nothing else under these types, and the dashboard refuses the same messages on its own side (`validatePanelApiMessage`); `panelBridgeEnergy.test.ts` proves the two agree. No capability is advertised: with an older parent the commands are refused (`call-api message not allowed.`) and the page says the panel needs updating instead of showing empty totals. The electricity tariff the page applies is not a Home Assistant setting: an administrator saves it in Casa UI's shared app configuration under `consumption.tariff` (see Shared documents).

## Shared documents

Three documents are shared by every device of the house: the dashboard layout with the security and rooms settings (`shared_house`), the archive of the four previous layouts (`dashboard_revisions`) and the app configurations (`app_configurations`: attention dismissals and preferences, automations, TV favourites, room properties, light lockouts). They used to be written with `frontend/set_system_data`, which stores whatever it gets. Two devices that both read revision N could both publish N+1, and the later one silently replaced the other's edits.

The Casa UI integration now keeps them itself (`.storage/casaui_shared_house`, `casaui_dashboard_revisions`, `casaui_app_configurations`) and writes them with compare-and-set:

- `casaui/config/get` with `{ document }` answers `{ document, value, revision, updated_at, fingerprint }`. `fingerprint` is the SHA-256 of the document's canonical JSON, and `value` and `fingerprint` are null while there is no document. Any signed-in user may read, as with `frontend/get_system_data`;
- `casaui/config/set` with `{ document, value, expected_fingerprint }` stores `value` (null clears the document, which the dashboard reset does) only if the document still has `expected_fingerprint` (null: there was none). The check and the write happen under one lock per document. It answers `{ status: "saved" | "conflict", document, value, revision, updated_at, fingerprint }`: the new document, or the stored one that was not replaced, which the dashboard merges with (the attention dismissals, automations, TV favourites and the layout editor each have their own merge). Only a Home Assistant administrator may write, as `frontend/set_system_data` required; members keep their own choices on their device as before. The integration also checks the shape of each document, that a new layout or app configuration continues the stored revision, a 1 MiB limit, and that objects and lists nest at most 64 levels deep (Home Assistant's JSON encoder gives up at 254, after which the document could be neither written nor answered).

The parent passes `casaui/config/get` only as exactly `{ type, document }` and `casaui/config/set` only as exactly `{ type, document, value, expected_fingerprint }`, with `document` one of the three names, `expected_fingerprint` null or 64 lower-case hex characters, and `value` null or a document of that kind (the shape checks of `SHARED_DOCUMENTS`, the same the integration makes) of at most 1 MiB of JSON. The dashboard refuses the same messages on its side, and `casaui/config/set` is administrative there like `frontend/set_system_data`. The parent advertises `shared_documents`.

Errors of websocket commands now reach the dashboard with Home Assistant's own message (`Unknown command.`, `Unauthorized`) instead of a generic text, since Home Assistant rejects with `{ code, message }` rather than an `Error`.

The integration is required. Before 0.1.0-beta.28 the three documents lived in the frontend system data under other keys, and before 1.0 the layout and its archive carried other schema names. From 0.1.0-beta.28 to 1.8 the integration imported each document once from its old key into its own file, and from 1.0 to 1.8 it served a document under an old schema name under the current one, storing the new name only with that document's next write. Since 1.9.0 neither the integration nor the dashboard reads those old keys or schema names:

- a document without its `.storage/casaui_*` file (a new install) starts empty, and nothing is imported from the frontend system data;
- the dashboard never reads or writes the old keys. When Home Assistant answers `Unknown command.` (the integration is missing, not loaded or too old) or the parent refuses the types, every read and write of the three documents is `unsupported`, and Casa UI says the integration is missing instead of saving anywhere else;
- the old keys keep what they last held. They are not deleted, since they are the owner's data, and can be removed by hand (see `docs/update-and-rollback.md`).

The layout and its archive carry the schema names `casaui-house-configuration` and `casaui-dashboard-revision-history`. The parent passes `casaui/config/set` only with these names, the dashboard reads only these, from Home Assistant and from its own cache, and the integration reports a stored file that still carries an old name as damaged. On the one house that ran releases before 1.0, every file carried the current names when this was checked on 2026-11-12.

The parent passes `frontend/get_system_data` and `frontend/set_system_data` for one key only: the dashboard reset marker (`casaui.dashboard-reset.v1`), which stays in the frontend system data. A read is exactly `{ type, key }`; a write exactly `{ type, key, value }` with `value` a reset marker or null. The dashboard refuses the same messages on its side (`validatePanelApiMessage`), and every other system data key is refused on both sides.

## Client error reports

When Casa UI breaks on a wall tablet or a phone, Home Assistant hears about it. The app collects what went wrong (`src/services/clientLog.ts`) and the Casa UI integration writes it to Home Assistant's log under `custom_components.casaui.frontend`, so it shows in Settings › System › Logs:

- `casaui/client_log/report` with `{ reports }` (any signed-in user) takes 1 to 20 reports and answers `{ accepted, rejected, throttled }`. A report is exactly `{ level, kind, message, stack, version, route, user_agent, device, count, first_seen, last_seen }`: `level` is `error` or `warning`; `kind` one of `render` (the error screen replaced the app), `crash` (an uncaught exception), `unhandled` (an unhandled promise rejection), `chunk_load` (a lazy chunk or language file did not load), `bridge` (the connection keeps dropping) or `command` (the same device command keeps failing); `message` one line of at most 500 characters; `stack` null or at most 2000 characters and 40 lines; `route` a path without query or fragment; `user_agent` a browser family such as `Chrome 131 / Android 14`; `device` null or a label of at most 60 characters; `count` 1 to 100000; the two times ISO 8601 with a time zone; the whole report at most 4 KB of UTF-8 JSON;
- `casaui/client_log/list` with nothing else (an administrator) answers `{ reports, totals }`: the last 200 reports kept in memory since Home Assistant started, newest first, each with `received_at`, `user_id` and `user_name`, and the accepted, rejected and throttled totals. It is the Casa UI log on Settings › Advanced ("Jurnal Casa UI" in Romanian).

The parent passes `casaui/client_log/report` only as exactly `{ type, reports }` with every report of that shape, and `casaui/client_log/list` only as exactly `{ type }`. The dashboard refuses the same messages on its side, and the integration checks every report again, drops an invalid one on its own (`rejected`), and takes at most 60 reports at once per user (then 6 a minute) and 240 for the whole house (then 30 a minute); the rest is `throttled` and mentioned once in the log.

What a report may carry is decided before it leaves the device, and again by the integration: no origins (a remote access host names the house), no query strings or fragments with parameters, nothing after `token=` or `code=` on its line, no other secret assignments, bearer tokens, JWTs or long opaque ids, and never entity states or other data of the house, only an error's message and stack frames. The app deduplicates by kind, message and first stack frame, sends about 10 seconds after a new problem and the same problem at most every 5 minutes, and keeps up to 40 waiting in `localStorage` (`casaui.clientLog.queue.v1`) for the next start, since a page that is going away cannot send with Home Assistant's authentication. An integration or a parent that does not know the commands (`Unknown command.`, `call-api message not allowed.`) stops the reporting until the next start, and the queue waits for an updated install. No capability is advertised for this.

## House modes

One tap puts the whole house into a mode ("Acasă", "Plecat", "Noapte", "Vacanță", renamable, up to 12). An administrator chooses each mode's actions in Casa UI (Settings › My home › Modes): lights on or off (all, some rooms or some lights, with a brightness), climate (off, or a mode and a target temperature), covers, media paused or off, scenes and scripts, and locking. Modes never unlock: unlocking stays on the lock tiles, behind Casa UI's PIN or passkey. "All climate" and a room's climate reach room heating and cooling only (an HVAC mode other than off, and a lowest set point up to 35 °C or 95 °F), so a milk formula maker or a water heater shown as climate is switched only when chosen by name. The integration runs them, so Home Assistant itself can switch the house: the select entity `select.casaui_mod_casa` ("Mod casă") has the modes as options, and the action `casaui.activate_mode` takes a `mode_id` (or a name) and returns the result. A mode can also switch by itself, opt-in per mode: when everyone has left (every person with a known state away for N minutes), when the first person comes home, at a time, or at sunset or sunrise with an offset, and only from the modes listed in `from_modes`. A trigger never runs the mode the house is already in, and nothing is automatic by default. The integration adds three websocket commands:

- `casaui/modes/get` with nothing else (any signed-in user) answers `{ modes, fingerprint, revision, updated_at, active_mode, last_activation, entity_id }`;
- `casaui/modes/set` with `{ modes, expected_fingerprint }` (an administrator) stores the modes only if they still have `expected_fingerprint`, under one lock, and answers `{ status: "saved" | "conflict", ...the same fields }`: the new modes, or the stored ones, which the dashboard shows again for the edit to be redone;
- `casaui/modes/activate` with `{ mode_id }` (any signed-in user) runs the mode and answers `{ mode_id, mode_name, status, actions, calls, succeeded, failed, failures, skipped, pending, started_at, finished_at, source, trigger, user_id, user_name }`. `status` is `ok`, `partial` (some calls failed; `failures` names up to 20 entities with Home Assistant's reason), `failed`, or `running` when the mode is still at work after 12 seconds (it finishes on its own and its outcome lands on the select entity). Actions on different kinds of device run in parallel, actions on the same kind (and every scene or script) one after the other in the listed order, at most 8 calls at once and 10 seconds each. The integration logs who activated which mode.

A mode is exactly `{ id, name, icon, actions, triggers }`: `id` 1 to 32 of `a-z0-9_`; `name` 1 to 40 characters without edge spaces, unique ignoring case; `icon` one of `home`, `away`, `night`, `vacation`, `morning`, `evening`, `movie`, `guests`, `work`, `eco`; at most 30 actions; `triggers` exactly `{ away: null | { minutes: 0-720 }, arrive: boolean, time: null | "HH:MM", sun: null | { event: "sunset" | "sunrise", offset: -180..180 }, from_modes: [other mode ids] }`. An action is exactly one of `{ kind: "lights", power, scope, targets, brightness }`, `{ kind: "climate", scope, targets, hvac_mode, temperature }`, `{ kind: "covers", position, scope, targets }`, `{ kind: "media", command, scope, targets }`, `{ kind: "locks", command: "lock", scope, targets }` or `{ kind: "run", entity }`, where `scope` is `all` (no targets), `areas` (1 to 50 area ids) or `entities` (1 to 50 entities of the action's domain), and `entity` a scene or a script. The whole list is at most 64 KiB of JSON.

The parent passes `casaui/modes/get` only as exactly `{ type }`, `casaui/modes/set` only as exactly `{ type, modes, expected_fingerprint }` with every mode and action of that shape and a 64 lower-case hex fingerprint, and `casaui/modes/activate` only as exactly `{ type, mode_id }`. The dashboard refuses the same messages on its side, where `casaui/modes/set` is administrative, and the integration checks everything again. No capability is advertised: with an older parent or integration the commands are refused (`call-api message not allowed.`, `Unknown command.`) and Casa UI shows no modes. Lock codes stay with Home Assistant: a lock that needs one fails in the result rather than receiving a code from Casa UI. An `unlock` action saved by an earlier release is still read, is refused when the modes are saved again, and is skipped with a warning in the log when its mode runs.

## Actionable notifications

Rules that send push notifications with buttons to chosen people of the house through the Home Assistant companion app (`notify.mobile_app_*`), configured on Settings › Administration › Notifications ("Notificări" in Romanian) and run by the integration, so they work with the app closed. There is no free-form YAML: a rule is one of six templates. `left_open` (a door, window or garage contact, or a cover, open for N minutes; "Close" when the cover supports it), `left_on` (lights, switches, fans, media or climate on while everyone is away, after a grace period, or on for longer than N minutes; "Turn off"), `unavailable` (unavailable for N minutes, one notification per device, named after the device), `low_battery` (below N %, at most once a day per device), `safety` (a leak, smoke, CO or gas sensor turning on: at once, critical, through quiet hours, never snoozed; with reminders it offers "Seen") and `custom` (a state held for N minutes, with an optional button that turns off, turns on, closes or locks). Every rule has recipients (people, each on every phone of theirs with the app, found from the person's user and device trackers, or single devices such as a wall tablet), quiet hours (sends wait until they end), reminders and "Snooze 1 h". The texts are in Home Assistant's server language.

- `casaui/notifications/get` with nothing else answers `{ document: "notifications", value, revision, updated_at, fingerprint, recipients, rule_status, language }`: the stored rules (`value` null while there are none), `recipients` as `{ people: [{ id, name, services }], devices: [{ id, name, person }] }`, and per rule `{ last_sent_at, entities, active, snoozed }`;
- `casaui/notifications/set` with `{ value, expected_fingerprint }` stores the rules only if they still have `expected_fingerprint` (null: there were none), under one lock, runs them at once and answers `{ status: "saved" | "conflict", document, value, revision, updated_at, fingerprint }`. The dashboard applies its change again to the rules of a conflict;
- `casaui/notifications/test` with `{ recipient }` sends one test notification with a "Got it" button and answers `{ status: "sent" | "partial" | "failed" | "no_recipients" | "throttled", targets }` (five tests in ten minutes);
- `casaui/notifications/history` with nothing else answers `{ entries }`, the last 100 notifications, tests and button presses, newest first, each with who pressed (`user_name`), never a user id or an action id;
- `casaui/notifications/item` with `{ notification_id }` (16 lower-case hex; any signed-in user the notification was sent to, or an administrator) answers what one notification said: `{ id, at, event, rule_kind, title, message, subtitle, page, entity_id, entity_name, recipients, buttons }`, with `buttons` `[{ action_id, title }]` only while they still work and only to a person who may press them. A tap on a notification opens it (`/casaui/notificare-<id>`);
- `casaui/notifications/act` with `{ action_id }` presses one of those buttons, as a press on the phone would, and answers `{ outcome }`;
- `casaui/notifications/summary` with nothing else (any signed-in user) answers `{ rules }`, each rule as a member reads it on Settings › My home › Notifications: `{ id, kind, name, enabled, entities, minutes, mode, threshold, state, action, quiet_hours, repeat_minutes, recipients }` with `action` the custom button's verb or null and `recipients` names only. No custom message, recipient ids, fingerprint or runtime state.

The other four are for administrators: their answers name the people and phones of the house, and they change or test the rules. The document is exactly `{ schema: "casaui-notifications", version: 1, rules }` with at most 50 rules. A rule is exactly `{ id, kind, name, enabled, entities, minutes, recipients, quiet_hours, repeat_minutes }` plus its template's fields (`mode` "away" or "duration" for `left_on`, `threshold` 5 to 50 for `low_battery`, and `state`, `action`, `message` for `custom`): `id` 1 to 24 of `a-z0-9` and not `test`; `name` at most 60 characters on one line; 0 to 50 unique entities of the template's domains (none only for `low_battery` and `safety`, meaning every matching sensor, the phones' own batteries left out); `minutes` within the template's bounds; 1 to 10 recipients, each `person.*` or `mobile_app_*`; `quiet_hours` null or exactly `{ start, end }` as two different `HH:MM`; `repeat_minutes` null or 15 to 1440 (5 to 1440 for `safety`, always null for `low_battery`); `action` null or exactly `{ verb, entity_id }` with a verb the target's domain supports.

The buttons are safe by construction: each carries an action id the integration issued, `CASAUI_<rule>_<VERB>_<64 random bits>`, and the `mobile_app_notification_action` event is honoured only for an id that is still pending (the latest notification of that rule and entity, at most 12 hours old, dropped when the condition ends), only from a Home Assistant user the notification was sent to (the event's context), and only once. The service runs as that user, so Home Assistant checks their permissions and the logbook names them. Nothing opens, unlocks or disarms. The integration never notifies in a loop: one notification per rule and entity every 5 minutes (1 for safety), 30 an hour for the house plus 20 for safety alarms, "stopped answering" held back for 10 minutes after a start, and a tag per rule and entity so a reminder replaces the previous notification and a resolved one is cleared. The rules are in `.storage/casaui_notifications` and the runtime state (episodes, pending buttons, last sends, history) in `.storage/casaui_notifications_state`, so a restart re-arms the timers from the current states without sending anything twice.

Casa UI's own notifications reach the installed app (`/casaui_app/`, opened from the home screen) through the browser's push service, with Casa UI's name and icon, instead of the companion app: Web Push (RFC 8291 encryption, RFC 8292 VAPID with a key the integration keeps), only to Apple's, Google's, Mozilla's and Microsoft's push services. A person with at least one such subscription gets every notification there and not on the companion app. Any signed-in user manages their own subscription:

- `casaui/push/key` with an optional `{ endpoint }` answers `{ public_key, subscribed }`: the application server key and whether that endpoint is this user's;
- `casaui/push/subscribe` with `{ endpoint, p256dh, auth, label? }` keeps this browser's subscription for the user;
- `casaui/push/unsubscribe` with `{ endpoint }` drops it; `casaui/push/test` with `{ endpoint }` sends one notification to it.

The parent and the dashboard pass these only in exactly those shapes (an `https://` endpoint of at most 1024 characters, keys of 16 to 128 base64url characters).

The parent passes `casaui/notifications/get`, `casaui/notifications/history` and `casaui/notifications/summary` only as exactly `{ type }`, `casaui/notifications/test` only as exactly `{ type, recipient }`, and `casaui/notifications/set` only as exactly `{ type, value, expected_fingerprint }` with every rule of that shape, a 64 lower-case hex or null fingerprint and at most 1 MiB of JSON. The dashboard refuses the same messages on its side, and the integration checks everything again. No capability is advertised: with an older parent or integration the commands are refused and the page says the integration needs an update.

## Protocol 6: connection, batching, heartbeat

- The context and snapshot messages carry `connected`, Home Assistant's own websocket state (`hass.connected`). While it is false the dashboard shows that Home Assistant is reconnecting and refuses commands; otherwise the frontend would queue them and run them minutes later, long after the dashboard reported a failure. A context message never demotes a working connection: it arrives with every Home Assistant update.
- State changes are gathered for 200 ms and sent as one `ha-panel-states-changed` message (`changes: [{ entityId, state }]`, `state: null` for a removed entity), so a burst of events re-renders the dashboard once.
- The heartbeat is `ha-panel-ping`, answered by `ha-panel-pong` with `connected`, instead of a full snapshot every 10 seconds. A full resynchronization still happens on load, after the page was hidden, and after Home Assistant comes back.
- `ha-panel-areas` carries the areas whenever `hass.areas` changes, so renamed or deleted rooms reach the dashboard without a reload.
- The app iframe is created with `allow="fullscreen; encrypted-media; autoplay; picture-in-picture"` for the TV and camera views.

The capabilities are `ha_connection`, `batched_states`, `heartbeat_ping` and `live_areas`. The dashboard keeps accepting the older per-entity `ha-panel-state-changed` and answers an older parent with `ha-panel-request-sync` heartbeats.

## Protocol 7: registry events

The app keeps one copy of Home Assistant's registries (entities, devices, labels, floors, areas) and used to poll them. From protocol 7 the parent tells it when one changed:

- the app sends `ha-panel-subscribe-registry-events` once it is connected, and again after a resynchronization; the message carries nothing;
- the parent subscribes, once per Home Assistant connection, to exactly the five events in `REGISTRY_EVENT_TYPES` (`area_registry_updated`, `device_registry_updated`, `entity_registry_updated`, `floor_registry_updated`, `label_registry_updated`), which Home Assistant lets any signed-in user subscribe to. No other event type can be requested: the message names none, and the list is fixed in the parent;
- it forwards `ha-panel-registry-updated` with `eventTypes`, the types seen in the last 500 ms, and nothing of the event's data. The app accepts only the same five types and reads the changed registry again through `config/*_registry/list`, which is already on the allow-list;
- the subscriptions end when the panel element is removed.

The capability is `registry_events`. With an older parent the app keeps a slow poll (every five minutes, and when the page comes back into view). With the direct websocket the app subscribes to the same five events itself.

## Installing Casa UI as an app

While the Casa UI panel is the page shown, the parent points the page's `<link rel="manifest">` at `app-manifest.json` beside the app (name and icon of Casa UI, `start_url` `/casaui`, `display: standalone`) and puts Home Assistant's own manifest back when the panel leaves. The browser's "install this site as an app" then installs Casa UI: its own window and icon, opening on the panel. Nothing else changes: the installed app is Home Assistant's frontend showing this panel, so signing in, the connection and the bridge are exactly those of a browser tab. A device reports `app: "installed"` when it runs that way.

## Deep links

Home Assistant hands a custom panel its `route`, so `/casaui/bebe` reaches the parent as the path `/bebe`. The parent forwards it in `ha-panel-route`, on load and whenever the route changes, and answers `ha-panel-request-route` with the current one. It only forwards a single lower-case segment (`^/[a-z0-9-]{1,32}$`); anything else is sent as an empty path. The dashboard then opens the route only if it is one it knows, and only once per new path, so returning from the camera view is not undone by a repeated message. The capability is advertised as `panel_route`.

Besides `/bebe`, the dashboard knows the pages a push notification leads to (`src/navigation/panelDeepLinks.ts`, the same names as `casaui.notify`'s `page`): `/acasa`, `/activitate` (the activity sheet), `/camere`, `/dispozitive`, `/media`, `/securitate`, `/consum`, `/automatizari`, `/setari`, `/notificari`, `/conturi` and `/ebloc` (the Consumption page, where the maintenance and its payments are). Once it has opened one, it sends `ha-panel-route-consumed`, and the parent puts Home Assistant's address back to `/casaui` the way Home Assistant's own `navigate(..., { replace: true })` does, only while the address is still that deep link. Without it, Home Assistant would stay on `/casaui/ebloc` while the user moved on inside the app, and a second notification to the same page would change nothing. An older parent ignores the message.

The baby monitor does not depend on this path alone. The integration also registers a second panel, `Bebe` at `/bebe`, whose `app_url` carries `?route=/bebe`, so the iframe opens on the camera from its first load, whatever bridge version a browser still has cached. That panel is registered with `embed_iframe: true`: Home Assistant removes an ordinary custom panel from the page after five minutes in the background, which would destroy the iframe and stop the sound, and it leaves embedded panels alone. The bridge then runs inside the iframe Home Assistant creates, and everything above applies unchanged. Since 0.1.0-beta.23 the main Casa UI panel is embedded the same way, so the radio keeps playing on a locked phone or in a background tab.

## Heartbeat and bridge loss

The dashboard also uses `ha-panel-request-sync` as a same-origin heartbeat. If the parent does not respond:

- after 20 seconds the state moves to `reconnecting`;
- after 40 seconds it moves to `offline`;
- the last snapshot stays visible but all commands are blocked;
- the first new snapshot brings the state back to `connected` without reopening the setup.

The bridge never turns a loss of connection into an OAuth error: authentication remains the responsibility of the Home Assistant session hosting the panel.

## House health

Settings › My home › House health lists what needs attention: batteries, devices and integrations that do not answer, the Zigbee network and the updates. Besides the states, the registries and `logbook/get_events` (for the history of the house's own Zigbee recovery helpers, when it has them), it reads two of Home Assistant's own websocket commands, both read-only:

- `config_entries/get`, which any signed-in user may send, answers every integration entry with `{ entry_id, domain, title, source, state, reason, error_reason_translation_key, disabled_by, ... }`. The page lists the entries that are neither disabled nor an ignored discovery and whose `state` is `setup_error`, `setup_retry`, `migration_error`, `not_loaded` or `failed_unload`, with Home Assistant's `reason`. Casa UI reads it when it starts and every 5 minutes (and when the page comes back into view), so the Activity inbox can hold one "House health" item while something on the page is critical.
- `zha/devices`, which Home Assistant answers administrators only, answers the Zigbee devices with `{ ieee, name, user_given_name, device_type, power_source, lqi, rssi, last_seen, available, device_reg_id, area_id, ... }` (about 3 KB each, the signatures included). The page asks only while it is open, only an administrator, and only where ZHA is installed, since Home Assistant logs every refused or unknown command.

The parent passes both only as exactly `{ type }`: no `domain` or `type_filter`, and nothing else. The dashboard refuses the same messages on its side. No capability is advertised: with an older parent the commands are refused (`call-api message not allowed.`) and the page says the Casa UI integration needs an update.

## Home Assistant's own settings

Settings › Home Assistant reads and changes Home Assistant's integrations, repairs, bell, log and backups through the Casa UI integration (`custom_components/casaui/ha_admin.py`), not through Home Assistant's own commands, so one place checks who asks. Every `casaui/ha/*` command answers an administrator only, whatever the transport.

| Command | Shape | Answer |
| --- | --- | --- |
| `casaui/ha/summary` | `{ type }` | the counts the Settings rows show |
| `casaui/ha/integrations` | `{ type }` | `{ entries }`: each entry with its integration's name, state, reason, devices and entities |
| `casaui/ha/integration_action` | `{ type, entry_id, action }`, `action` one of `reload`, `enable`, `disable`, `delete` | `{ ok, state, reason }`; Casa UI's own entry is never disabled or deleted (`not_allowed`) |
| `casaui/ha/repairs` | `{ type, language }` | `{ issues }`, worded in that language when the integration has the words, else in English |
| `casaui/ha/repair_ignore` | `{ type, domain, issue_id, ignore }` | `{ ok }` |
| `casaui/ha/notifications` | `{ type }` | `{ notifications }` of the bell |
| `casaui/ha/notification_dismiss` | `{ type, notification_id }`, `"*"` for all | `{ ok }` |
| `casaui/ha/log`, `casaui/ha/log_clear` | `{ type }` | `{ available, entries }` of system_log; `{ ok }` |
| `casaui/ha/backups`, `casaui/ha/backup_create` | `{ type }` | `{ available, backups, agent_errors, in_progress }`; `{ ok }` |
| `casaui/ha/backup_delete`, `casaui/ha/backup_download` | `{ type, backup_id }` | `{ ok, failed_locations }`; `{ path }`, the download route signed for 60 seconds for this user |
| `casaui/ha/automation_source` | `{ type, entity_id }`, an `automation.*` entity | `{ movable, reason, file, line }`: where the automation is kept and whether it can be moved into automations.yaml |
| `casaui/ha/automation_move` | `{ type, entity_id }` | `{ id, entity_id, file, backup }`; refused (`not_allowed`) with the reason: `uses_tags`, `layout`, `rolled_back`... (`custom_components/casaui/automation_move.py`) |
| `casaui/ha/addons`, `casaui/ha/store` | `{ type }` | `{ available, addons }` installed; `{ available, addons, repositories }` of the store. `available` is false without the Supervisor (`custom_components/casaui/ha_addons.py`) |
| `casaui/ha/addon`, `casaui/ha/addon_logs` | `{ type, slug }` | one add-on in full (boot, watchdog, auto_update, ingress, options, schema); `{ log, truncated }`, its last 120000 characters |
| `casaui/ha/addon_action` | `{ type, slug, action, backup? }`, `action` one of `start`, `stop`, `restart`, `update`, `uninstall`; `backup` only with `update` | `{ ok }`; an update runs in the background |
| `casaui/ha/addon_set` | `{ type, slug }` and one or more of `boot` (`auto`/`manual`), `watchdog`, `auto_update` | `{ ok }` |
| `casaui/ha/addon_options` | `{ type, slug, options }`, an object of at most 64000 characters as JSON | `{ ok }` after the Supervisor accepts it; refused (`invalid_format`) with the Supervisor's reason |
| `casaui/ha/addon_ingress` | `{ type, slug }` | `{ session, url }`: an ingress session for this user; the app sets the `ingress_session` cookie on `/api/hassio_ingress/` and opens `url` in a frame |
| `casaui/ha/store_install` | `{ type, slug }` | `{ ok }`; installs in the background |
| `casaui/ha/flow_handlers` | `{ type }` | `{ handlers }`: each integration that sets up from the interface, `{ domain, handler, name, kind }` (`custom_components/casaui/ha_flows.py`) |
| `casaui/ha/flow_progress` | `{ type, language? }` | `{ flows }`: what Home Assistant found on its own, `{ flow_id, handler, name, title, source, can_ignore }` |
| `casaui/ha/flow_start` | `{ type, handler, language? }` | the first step, put into words: `{ flow_id, handler, name, type, step_id, title, description, fields, errors, menu, reason, entry_title, url }`; each field `{ name, label, help, required, kind, default, options, ... }`, `kind` `unsupported` for one Casa UI does not draw |
| `casaui/ha/flow_step` | `{ type, flow_id, user_input?, language? }`, `user_input` named plain values (a section one level deep), at most 32000 characters as JSON | the next step, in the same shape; without `user_input` the current one again |
| `casaui/ha/flow_abort`, `casaui/ha/flow_ignore` | `{ type, flow_id }` | `{ ok }`; ignore as Home Assistant's Ignore does, for a found device with a unique id |
| `casaui/ha/users` | `{ type }` | `{ users, i_am_owner }`: each account `{ id, name, username, admin, owner, active, local_only, me }`, never the ones Home Assistant made for itself (`custom_components/casaui/ha_users.py`) |
| `casaui/ha/user_create` | `{ type, name, username, password, admin?, local_only? }` | `{ user }`; `username_exists` when taken |
| `casaui/ha/user_update` | `{ type, user_id }` and one or more of `name`, `admin`, `active`, `local_only` | `{ user }`; the owner and oneself stay active administrators (`cannot_change_owner`, `cannot_change_self`) |
| `casaui/ha/user_password` | `{ type, user_id, password }` | `{ ok }`; the owner only, as in Home Assistant |
| `casaui/ha/user_delete` | `{ type, user_id }` | `{ ok }`; never the owner or oneself |
| `casaui/ha/backup_restore` | `{ type, backup_id, everything?, password? }` | `{ ok }`, and Home Assistant restarts into the backup: everything it holds, or (`everything: false`) Home Assistant's settings and history only; `password_incorrect` for a wrong password |
| `casaui/ha/energy` | `{ type }` | `{ available, sources, devices, candidates }`: the Energy dashboard's sources with their sensors, the devices it follows, and the energy sensors that could be added (`custom_components/casaui/ha_system.py`) |
| `casaui/ha/energy_device` | `{ type, statistic_id, add, name? }` | the same answer, with that device followed or not |
| `casaui/ha/network` | `{ type }` | `{ available, internal_url, external_url, adapters, configured_adapters }` |
| `casaui/ha/network_urls` | `{ type }` and `internal_url`, `external_url` or both: `""` (none) or `http(s)://host[:port]`, nothing more | the same answer; `invalid_url` otherwise |
| `casaui/ha/network_adapters` | `{ type, adapters }`, up to 32 names Home Assistant knows; none means automatic | the same answer |
| `casaui/ha/voice` | `{ type }` | `{ available, pipelines, preferred, entities }`: the voice assistants and what the voice may control |
| `casaui/ha/voice_preferred` | `{ type, pipeline_id }` | the same answer |
| `casaui/ha/voice_expose` | `{ type, entity_ids, expose }`, 1 to 500 entities | `{ ok }` |
| `casaui/ha/template` | `{ type, template }`, at most 20000 characters | `{ ok, result, truncated }`, or `{ ok: false, error }` (a render that would take over 5 seconds is `timeout`) |
| `casaui/ha/action` | `{ type, domain, service, data? }`, data at most 32000 characters as JSON | `{ ok, response, truncated }`: what the action returned, run as this user |
| `casaui/ha/server` | `{ type, action }`, one of `check_config`, `reload_all`, `restart` | `{ valid, errors, warnings }`; `{ ok }`; `{ ok, valid, errors, warnings }`, a restart only when the configuration checks out |
| `casaui/ha/supervisor` | `{ type }` | `{ enabled, last_run, interval_minutes, journal, chat, asking, ignored, ai }`: what Casa UI's supervisor fixed and found, newest first, and the conversation with its AI, oldest first (`custom_components/casaui/supervisor.py`) |
| `casaui/ha/supervisor_set` | `{ type }` and one or more of `enabled`, `ignore` / `unignore` (an entry_id), `ai_enabled`, `ai_entity` (an `ai_task.*` or null) | the same answer |
| `casaui/ha/supervisor_run` | `{ type }` | `{ rows }`: it looks now; how many journal rows that added |
| `casaui/ha/supervisor_clear` | `{ type }` | the same answer as `casaui/ha/supervisor`, with an empty journal |
| `casaui/ha/supervisor_ask` | `{ type, message, mode? }` (`chat`, the default, or `fix`) | the same answer as `casaui/ha/supervisor`, with `asking: true` and the question last in `chat`; the AI's answer (`{ id, at, role: "ai", text, rows }`, `rows` naming the journal rows of what it did) joins `chat` when it is done. Errors: `busy`, `ai_off`, `no_ai` |
| `casaui/ha/supervisor_chat_clear` | `{ type }` | the same answer, with an empty `chat` (unless a question is being answered) |
| `casaui/ha/supervisor_undo` | `{ type, row_id }` | the same answer as `casaui/ha/supervisor`: the AI's change in that journal row taken back (a YAML file restored from its backup, an entity enabled again); rows that can be taken back carry `undoable: true` |

The helpers, zones, people and general settings use Home Assistant's own commands, which it answers to administrators for every write: `<kind>/list`, `<kind>/create`, `<kind>/update` and `<kind>/delete` for `input_boolean`, `input_button`, `input_number`, `input_select`, `input_text`, `input_datetime`, `counter`, `timer`, `zone` and `person`, and `get_config` and `config/core/update`. The parent passes each only with the fields that kind takes, each of the right type (`HA_COLLECTIONS` and `isValidHaCollectionMessage`; the same table in `src/services/haCollectionsProtocol.ts`): an update names its item (`<kind>_id`) and changes at least one field, a delete names only its item, and the general settings take only the location, units, time zone, currency, country and language, never the addresses.

The e-bloc.ro apartments are managed the same way, administrators only (`custom_components/casaui/ebloc_ws.py`, Settings › e-bloc.ro):

| Command | Shape | Answer |
| --- | --- | --- |
| `casaui/ebloc/list` | `{ type }` | `{ accounts }`: each apartment with its title, e-mail address, status (`ok`, `auth_failed`, `error`, `loading`), amount due, last day of payment, meters and entity ids; never the password |
| `casaui/ebloc/apartments` | `{ type, username, password }` | `{ apartments }` the account sees, each with `added` |
| `casaui/ebloc/add` | `{ type, username, password, apartment }` | `{ subentry_id }`; the password is checked with the portal again |
| `casaui/ebloc/update` | `{ type, subentry_id, username, password }` | `{ subentry_id }`, once the portal accepts the new sign-in |
| `casaui/ebloc/remove` | `{ type, subentry_id }` | `{ removed }`; the apartment's device and entities go with it |

A refusal's message is its code (`invalid_auth`, `cannot_connect`, `no_apartments`, `already_configured`, `apartment_missing`, `not_found`, `not_loaded`), which the app words in the reader's language (`src/services/eblocProtocol.ts`).

The DIGI România accounts too (`custom_components/casaui/digi_ws.py`, Settings › Accounts and services › DIGI). DIGI's sign-in has steps, held by the integration under a `login_id` for ten minutes; a method and an address are named by their place in the list given:

| Command | Shape | Answer |
| --- | --- | --- |
| `casaui/digi/list` | `{ type }` | `{ accounts }`: each with its e-mail address, address, status (`ok`, `signed_out`, `error`, `loading`), amount due, next due date, unpaid invoices, the latest invoice and entity ids |
| `casaui/digi/sign_in` | `{ type, username, password, subentry_id? }` | the next step; with `subentry_id` it renews that account's session |
| `casaui/digi/send_code` | `{ type, login_id, method }` | `{ login_id, step: "code" }` once DIGI sent the code |
| `casaui/digi/verify` | `{ type, login_id, code }` | the next step |
| `casaui/digi/address` | `{ type, login_id, address }` | `{ step: "done", subentry_id }` |
| `casaui/digi/remove` | `{ type, subentry_id }` | `{ removed }`; the account's device, entities and session go with it |

A step is `{ login_id, step: "method", methods }`, `{ login_id, step: "code" }`, `{ login_id, step: "address", addresses }` or `{ step: "done", subentry_id }`. The password is never kept: the session's cookies are, apart from the entry. A refusal's message is its code (`invalid_auth`, `cannot_connect`, `code_not_sent`, `invalid_code`, `expired`, `already_configured`, `wrong_account`, `not_found`, `not_loaded`), worded by the app (`src/services/digiProtocol.ts`).

The cars and when their papers expire (`custom_components/casaui/vehicles.py`, Settings › Accounts and services › Car), administrators only. The official checks all ask for a captcha, so the dates are written here and Casa UI reminds the house each morning, 30, 7, 1 and 0 days before:

| Command | Shape | Answer |
| --- | --- | --- |
| `casaui/vehicles/list` | `{ type }` | `{ vehicles }`: each with its `vehicle_id`, name, plate, VIN, `reminders` and `documents` (`{ kind: { expires, note, days_left, entity_id } }`) |
| `casaui/vehicles/save` | `{ type, vehicle_id?, name, plate, vin, reminders, documents }` | `{ vehicle_id }`; without `vehicle_id` it adds a car. `documents` is `{ kind: { expires, note? } }`, kind one of `rovinieta`, `rca`, `itp`, `casco`, `trusa`, `extinctor`, expires `YYYY-MM-DD` or null |
| `casaui/vehicles/remove` | `{ type, vehicle_id }` | `{ removed }`; the car's device and sensors go with it |

A refusal's message is its code (`invalid`, `already_configured`, `not_found`, `too_many`), worded by the app (`src/services/vehiclesProtocol.ts`).

The house's calendars (`custom_components/casaui/calendar_ws.py`, the Calendar sheet and Home's calendar card). Reading needs the right to read a calendar, changing it the right to control it:

| Command | Shape | Answer |
| --- | --- | --- |
| `casaui/calendar/events` | `{ type, entity_ids, start, end }` | `{ calendars, events }`: each calendar's name, colour, `can_create`, `can_update`, `can_delete` and what `series` means (`all` or `future`); each event with its `uid`, `recurrence_id` and `rrule` |
| `casaui/calendar/event/create` | `{ type, entity_id, event }` | `{ done }` |
| `casaui/calendar/event/update` | `{ type, entity_id, uid, scope, event, recurrence_id?, original_start? }` | `{ done }` |
| `casaui/calendar/event/delete` | `{ type, entity_id, uid, scope, recurrence_id?, original_start? }` | `{ done }` |
| `casaui/places/search` | `{ type, query, language? }` | `{ places }`: up to six real places (`name`, `address`, `label`, `latitude`, `longitude`) for the text typed in an event's location, nearest to the house first (OpenStreetMap data through Photon, `places.py`) |

`event` is `{ summary, start, end, all_day, location?, description? }`, and `scope` is `this` or `series`. A CalDAV calendar (iCloud) only supports adding in Home Assistant, so the integration changes and deletes its events itself, over the CalDAV connection Home Assistant holds (`calendar_caldav.py`). A refusal's message is its code (`not_found`, `read_only`, `invalid`, `event_missing`, `series_all_day`, `cannot_connect`, `unauthorized`), worded by the app (`src/services/calendarProtocol.ts`).

The parent passes each only in exactly that shape (`isValidHaAdminMessage`, `isValidEblocMessage`, `isValidDigiMessage`, `isValidVehiclesMessage`, `isValidCalendarMessage`), and the app refuses the same messages (`src/services/haAdminProtocol.ts`). An older parent refuses them as not allowed, and the pages then ask for the latest Casa UI. A setup step with a field Casa UI does not draw (a map, a duration, an area) opens Home Assistant's own dialog for that integration, in a frame below Casa UI's header (same origin, the reader's own session).
