# Home Assistant Panel Bridge (Iframe)

If you install the dashboard as `panel_custom` in Home Assistant, you can avoid tokens/OAuth inside the iframe and directly use the already authenticated HA session of the parent.

The `name` value in `configuration.yaml` must be exactly `ha-dashboard-builder-panel`, because it has to match the name registered through `customElements.define`.

## Updated panel JS

```js
const PANEL_BRIDGE_PROTOCOL_VERSION = 6;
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
]);
// State changes are gathered this long and sent as one message, so a burst
// of events re-renders the dashboard once instead of once per entity.
const STATE_BATCH_MS = 200;
const ALLOWED_WS_TYPES = new Set([
  "auth/current_user", "auth/list", "auth/sign_path", "config/auth/list", "get_services",
  "weather/get_forecasts", "call_service", "history/history_during_period",
  "logbook/get_events", "frontend/get_system_data", "frontend/set_system_data",
  "frontend/get_user_data", "frontend/set_user_data",
  "config/entity_registry/list",
  "config/entity_registry/list_for_display", "config/entity_registry/update",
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
  "casaui/config/get", "casaui/config/set",
]);
const HA_NAME = /^[a-z0-9_]+$/;
const REQUEST_ID = /^ha-panel-call-(?:service|api|rest)-\d{10,}-[a-z0-9]+$/;
// The REST channel exists because automation CRUD has no websocket equivalent:
// homeassistant/components/config/automation.py registers an
// EditIdBasedConfigView and nothing else. One route family, three methods.
const REST_AUTOMATION_CONFIG_PREFIX = "config/automation/config/";
const REST_CONFIG_ID = /^[A-Za-z0-9_-]{1,128}$/;
const REST_METHODS = new Set(["GET", "POST", "DELETE"]);
const REST_MAX_PAYLOAD_CHARS = 65536;
const SHARED_HOUSE_KEY = "premium-home.shared-house.v1";
const DASHBOARD_REVISIONS_KEY = "premium-home.dashboard-revisions.v1";
const DASHBOARD_RESET_MARKER_KEY = "premium-home.dashboard-reset.v1";
const APP_CONFIGURATIONS_KEY = "casaui.app-configurations.v1";
const FRONTEND_CORE_USER_DATA_KEY = "core";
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
// A deep link below the panel, e.g. /casaui/bebe. One lower-case segment.
const PANEL_ROUTE_PATH = /^\/[a-z0-9-]{1,32}$/;
const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isValidService = (domain, service, data) =>
  typeof domain === "string" && HA_NAME.test(domain) &&
  typeof service === "string" && HA_NAME.test(service) && isRecord(data);
const isValidSharedHouseDocument = (value) =>
  isRecord(value) &&
  value.schema === "premium-home-house-configuration" &&
  value.version === 1 &&
  Number.isSafeInteger(value.revision) && value.revision > 0 &&
  typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
  typeof value.updatedByUserId === "string" &&
  isRecord(value.dashboard) && Array.isArray(value.dashboard.sections) && Array.isArray(value.dashboard.widgets) &&
  isRecord(value.security) && isRecord(value.rooms);
const isValidDashboardRevisionHistory = (value) =>
  isRecord(value) &&
  value.schema === "premium-home-dashboard-revision-history" &&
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
const isValidWsMessage = (message) => {
  if (!isRecord(message) || typeof message.type !== "string" || !ALLOWED_WS_TYPES.has(message.type)) return false;
  if (message.type === "frontend/get_system_data") {
    return message.key === SHARED_HOUSE_KEY || message.key === DASHBOARD_REVISIONS_KEY ||
      message.key === DASHBOARD_RESET_MARKER_KEY || message.key === APP_CONFIGURATIONS_KEY;
  }
  if (message.type === "frontend/set_system_data") {
    if (message.value === null) {
      return message.key === SHARED_HOUSE_KEY || message.key === DASHBOARD_REVISIONS_KEY ||
        message.key === DASHBOARD_RESET_MARKER_KEY || message.key === APP_CONFIGURATIONS_KEY;
    }
    if (message.key === SHARED_HOUSE_KEY) return isValidSharedHouseDocument(message.value);
    if (message.key === DASHBOARD_REVISIONS_KEY) return isValidDashboardRevisionHistory(message.value);
    if (message.key === DASHBOARD_RESET_MARKER_KEY) return isValidDashboardResetMarker(message.value);
    if (message.key === APP_CONFIGURATIONS_KEY) return isValidAppConfigurations(message.value);
    return false;
  }
  if (message.type === "frontend/get_user_data") {
    return message.key === FRONTEND_CORE_USER_DATA_KEY;
  }
  if (message.type === "frontend/set_user_data") {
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
  if (message.type === "casaui/config/get") {
    // Exactly { type, document }, for one of the three shared documents.
    return SHARED_DOCUMENTS.has(message.document) && hasOnlyKeys(message, ["type", "document"]);
  }
  if (message.type === "casaui/config/set") {
    // Exactly { type, document, value, expected_fingerprint }: a whole document
    // of that kind (or null to clear it) and the fingerprint it was based on.
    return isValidSharedDocumentWrite(message);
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
    this._onMessage = this._onMessage.bind(this);
  }

  set hass(hass) {
    this._hass = hass;
    this._syncToIframe();
  }

  set panel(panel) {
    this._panel = panel;
    this._render();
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
  }

  disconnectedCallback() {
    window.removeEventListener("message", this._onMessage);
    if (this._batchTimer) {
      clearTimeout(this._batchTimer);
      this._batchTimer = null;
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

  _postToIframe(payload) {
    if (!this._iframe?.contentWindow) return;
    this._iframe.contentWindow.postMessage(payload, window.location.origin);
  }

  // Whether Home Assistant's own websocket is up. While it is down, calls
  // are queued by the frontend and would run long after the dashboard gave up.
  _haConnected() {
    return this._hass?.connected !== false;
  }

  _postContext(force = true) {
    if (!this._hass) return;
    const connected = this._haConnected();
    const key = `${connected}|${JSON.stringify(this._hass.locale ?? null)}`;
    if (!force && key === this._lastContextKey) return;
    this._lastContextKey = key;
    this._postToIframe({
      type: "ha-panel-context",
      hassUrl: window.location.origin,
      locale: this._hass.locale ?? null,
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
      locale: this._hass.locale ?? null,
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
        await this._hass.callService(payload.domain, payload.service, payload.serviceData ?? {});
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
- Iframe -> parent:
  - `ha-panel-ready`
  - `ha-panel-request-sync`
  - `ha-panel-call-service`
  - `ha-panel-call-api`
  - `ha-panel-call-rest`
  - `ha-panel-request-route`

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

The Radio section of the Media page plays the stations of the Music Assistant library. On a Music Assistant player it calls `music_assistant.play_media` through `call_service`, which needs nothing new. On the device showing the dashboard it plays the station in an `<audio>` element through the Casa UI integration, which adds two things:

- `casaui/radio/stations`, a websocket command that lists the library radios (name, `library://radio/<id>`, logo, favourite);
- `casaui/radio/favorite`, a websocket command that adds one library radio to Music Assistant's favourites or takes it out (`{ uri, favorite }`). The parent passes it only as exactly `{ type, uri, favorite }`, with `uri` matching `^library://radio/\d{1,9}$` and `favorite` a boolean, and the integration checks the same again. An older panel file refuses it, and the dashboard then says the favourite could not be saved;
- `/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F<id>`, which relays that one station's stream. It resolves the address itself from Music Assistant (Radio Browser, SomaFM or a manual URL) and never fetches a URL given by the browser. Most Romanian stations stream over plain http, which a browser will not play inside the https dashboard; the relay also accepts the "ICY 200 OK" answer of old Shoutcast servers.

An `<audio>` element cannot send the Home Assistant token, so the relay is opened with a signed path, as the camera socket is. `auth/sign_path` therefore also accepts exactly that path shape (`^/api/casaui/radio/stream\?uri=library%3A%2F%2Fradio%2F\d{1,9}$`) and nothing else. The parent advertises `radio_stream` and raises `bridgeProtocolVersion` to 5; with an older panel file the dashboard offers only the Music Assistant players.

## TV

The TV section of the Media page plays the channels of the DigiTV add-on on the Home Assistant host. The add-on answers on the home network only and wants an access token, so the page never talks to it: the Casa UI integration relays it, and the add-on's token stays inside Home Assistant. The integration adds two things:

- `casaui/tv/session`, a websocket command any signed-in user may send. It finds the add-on through the Supervisor and answers `{ available: true, prefix: "/api/casaui/tv/<session>", expires_at }` or `{ available: false, reason }`, with `reason` one of `not_installed`, `stopped` or `unreachable`. Sending the current `session` back renews it for another 12 hours instead of starting a new one. The parent passes it only as exactly `{ type }` or `{ type, session }`, with `session` matching `^[A-Za-z0-9_-]{43}$`;
- `/api/casaui/tv/<session>/...`, which relays the add-on's own API for that session and nothing else: the channel list, the guide, a channel's stream links, its DASH manifest and segments, and its Widevine licence. Every link in those answers is rewritten to lead back through the same session, so Shaka fetches everything from Home Assistant's own origin and the page's CSP needs no extra origin.

A `<video>` element and Shaka cannot send the Home Assistant token, so the session id in the path is the credential: 256 random bits, bound to the user who asked for it, kept in memory only (a Home Assistant restart forgets it and the page asks again) and refused once that user is deactivated. No path is signed, so `auth/sign_path` is unchanged. An older panel file refuses the command, and the TV page then says it cannot start through Home Assistant.

## Shared documents

Three documents are shared by every device of the house: the dashboard layout with the security and rooms settings (`shared_house`), the archive of the four previous layouts (`dashboard_revisions`) and the app configurations (`app_configurations`: attention dismissals and preferences, automations, TV favourites, room properties, light lockouts). They used to be written with `frontend/set_system_data`, which stores whatever it gets. Two devices that both read revision N could both publish N+1, and the later one silently replaced the other's edits.

The Casa UI integration now keeps them itself (`.storage/casaui_shared_house`, `casaui_dashboard_revisions`, `casaui_app_configurations`) and writes them with compare-and-set:

- `casaui/config/get` with `{ document }` answers `{ document, value, revision, updated_at, fingerprint }`. `fingerprint` is the SHA-256 of the document's canonical JSON, and `value` and `fingerprint` are null while there is no document. Any signed-in user may read, as with `frontend/get_system_data`;
- `casaui/config/set` with `{ document, value, expected_fingerprint }` stores `value` (null clears the document, which the dashboard reset does) only if the document still has `expected_fingerprint` (null: there was none). The check and the write happen under one lock per document. It answers `{ status: "saved" | "conflict", document, value, revision, updated_at, fingerprint }`: the new document, or the stored one that was not replaced, which the dashboard merges with (the attention dismissals, automations, TV favourites and the layout editor each have their own merge). Only a Home Assistant administrator may write, as `frontend/set_system_data` required; members keep their own choices on their device as before. The integration also checks the shape of each document, that a new layout or app configuration continues the stored revision, and a 1 MiB limit.

The parent passes `casaui/config/get` only as exactly `{ type, document }` and `casaui/config/set` only as exactly `{ type, document, value, expected_fingerprint }`, with `document` one of the three names, `expected_fingerprint` null or 64 lower-case hex characters, and `value` null or a document of that kind (the same checks as `frontend/set_system_data` makes for its key) of at most 1 MiB of JSON. The dashboard refuses the same messages on its side, and `casaui/config/set` is administrative there like `frontend/set_system_data`. The parent advertises `shared_documents`.

Errors of websocket commands now reach the dashboard with Home Assistant's own message (`Unknown command.`, `Unauthorized`) instead of a generic text, since Home Assistant rejects with `{ code, message }` rather than an `Error`.

Moving the documents takes one release:

- on its first access the integration imports each document from the frontend system data key it used to live under, once. If that store cannot be read, the command answers "not supported" and nothing is written, so the dashboard keeps using the old keys rather than an empty store;
- every write is copied back to the old key, so a Casa UI still open in a tab from before the update, and a rollback, see current data. A write such a tab makes there is taken over when it is the next revision of the stored document, and otherwise replaced by the stored one; an empty or damaged old key never clears the store;
- a dashboard whose integration answers `Unknown command.`, or whose parent is older and refuses the types, uses `frontend/get_system_data` and `frontend/set_system_data` as before. It decides on its first read and never switches on a write.

The reset marker (`premium-home.dashboard-reset.v1`) stays in the frontend system data.

## Protocol 6: connection, batching, heartbeat

- The context and snapshot messages carry `connected`, Home Assistant's own websocket state (`hass.connected`). While it is false the dashboard shows that Home Assistant is reconnecting and refuses commands; otherwise the frontend would queue them and run them minutes later, long after the dashboard reported a failure. A context message never demotes a working connection: it arrives with every Home Assistant update.
- State changes are gathered for 200 ms and sent as one `ha-panel-states-changed` message (`changes: [{ entityId, state }]`, `state: null` for a removed entity), so a burst of events re-renders the dashboard once.
- The heartbeat is `ha-panel-ping`, answered by `ha-panel-pong` with `connected`, instead of a full snapshot every 10 seconds. A full resynchronization still happens on load, after the page was hidden, and after Home Assistant comes back.
- `ha-panel-areas` carries the areas whenever `hass.areas` changes, so renamed or deleted rooms reach the dashboard without a reload.
- The app iframe is created with `allow="fullscreen; encrypted-media; autoplay; picture-in-picture"` for the TV and camera views.

The capabilities are `ha_connection`, `batched_states`, `heartbeat_ping` and `live_areas`. The dashboard keeps accepting the older per-entity `ha-panel-state-changed` and answers an older parent with `ha-panel-request-sync` heartbeats.

## Deep links

Home Assistant hands a custom panel its `route`, so `/casaui/bebe` reaches the parent as the path `/bebe`. The parent forwards it in `ha-panel-route`, on load and whenever the route changes, and answers `ha-panel-request-route` with the current one. It only forwards a single lower-case segment (`^/[a-z0-9-]{1,32}$`); anything else is sent as an empty path. The dashboard then opens the route only if it is one it knows, and only once per new path, so returning from the camera view is not undone by a repeated message. The capability is advertised as `panel_route`.

The baby monitor does not depend on this path alone. The integration also registers a second panel, `Bebe` at `/bebe`, whose `app_url` carries `?route=/bebe`, so the iframe opens on the camera from its first load, whatever bridge version a browser still has cached. That panel is registered with `embed_iframe: true`: Home Assistant removes an ordinary custom panel from the page after five minutes in the background, which would destroy the iframe and stop the sound, and it leaves embedded panels alone. The bridge then runs inside the iframe Home Assistant creates, and everything above applies unchanged. Since 0.1.0-beta.23 the main Casa UI panel is embedded the same way, so the radio keeps playing on a locked phone or in a background tab.

## Heartbeat and bridge loss

The dashboard also uses `ha-panel-request-sync` as a same-origin heartbeat. If the parent does not respond:

- after 20 seconds the state moves to `reconnecting`;
- after 40 seconds it moves to `offline`;
- the last snapshot stays visible but all commands are blocked;
- the first new snapshot brings the state back to `connected` without reopening the setup.

The bridge never turns a loss of connection into an OAuth error: authentication remains the responsibility of the Home Assistant session hosting the panel.
