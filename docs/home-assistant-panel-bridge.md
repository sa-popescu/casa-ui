# Home Assistant Panel Bridge (Iframe)

If you install the dashboard as `panel_custom` in Home Assistant, you can avoid tokens/OAuth inside the iframe and directly use the already authenticated HA session of the parent.

The `name` value in `configuration.yaml` must be exactly `ha-dashboard-builder-panel`, because it has to match the name registered through `customElements.define`.

## Updated panel JS

```js
const PANEL_BRIDGE_PROTOCOL_VERSION = 2;
const PANEL_BRIDGE_CAPABILITIES = Object.freeze([
  "shared_configuration",
  "app_configurations",
  "revision_history",
  "dashboard_reset_marker",
]);
const ALLOWED_WS_TYPES = new Set([
  "auth/current_user", "auth/list", "config/auth/list", "get_services",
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
]);
const HA_NAME = /^[a-z0-9_]+$/;
const REQUEST_ID = /^ha-panel-call-(?:service|api)-\d{10,}-[a-z0-9]+$/;
const SHARED_HOUSE_KEY = "premium-home.shared-house.v1";
const DASHBOARD_REVISIONS_KEY = "premium-home.dashboard-revisions.v1";
const DASHBOARD_RESET_MARKER_KEY = "premium-home.dashboard-reset.v1";
const APP_CONFIGURATIONS_KEY = "casaui.app-configurations.v1";
const FRONTEND_CORE_USER_DATA_KEY = "core";
const PANEL_URL_PATH = /^[a-z0-9_-]{1,64}$/i;
const CORE_FIELD_NAME = /^[A-Za-z0-9_]{1,64}$/;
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
  return message.type !== "call_service" ||
    isValidService(message.domain, message.service, message.service_data ?? {});
};

class HaDashboardBuilderPanel extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._panel = null;
    this._iframe = null;
    this._lastStates = {};
    this._areas = null;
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

  connectedCallback() {
    this.style.display = "block";
    this.style.width = "100%";
    this.style.height = "100vh";
    window.addEventListener("message", this._onMessage);
    this._render();
  }

  disconnectedCallback() {
    window.removeEventListener("message", this._onMessage);
  }

  _render() {
    if (this._iframe) return;

    const appUrl = new URL(this._panel?.config?.app_url || "/local/dashboard/index.html", window.location.origin);
    if (appUrl.origin !== window.location.origin) throw new Error("The Casa UI panel must be served from the same origin.");
    this._iframe = document.createElement("iframe");
    this._iframe.id = "ha-dashboard-frame";
    this._iframe.src = appUrl.toString();
    this._iframe.style.cssText = "width:100%;height:100%;border:none;display:block";
    this.replaceChildren(this._iframe);
    this._iframe.addEventListener("load", () => {
      this._postContext();
      void this._postSnapshot();
    });
  }

  _postToIframe(payload) {
    if (!this._iframe?.contentWindow) return;
    this._iframe.contentWindow.postMessage(payload, window.location.origin);
  }

  _postContext() {
    if (!this._hass) return;
    this._postToIframe({
      type: "ha-panel-context",
      hassUrl: window.location.origin,
      locale: this._hass.locale ?? null,
      bridgeProtocolVersion: PANEL_BRIDGE_PROTOCOL_VERSION,
      capabilities: PANEL_BRIDGE_CAPABILITIES,
    });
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
    const areas = await this._loadAreas();
    this._postToIframe({
      type: "ha-panel-snapshot",
      hassUrl: window.location.origin,
      locale: this._hass.locale ?? null,
      bridgeProtocolVersion: PANEL_BRIDGE_PROTOCOL_VERSION,
      capabilities: PANEL_BRIDGE_CAPABILITIES,
      states: this._hass.states ?? {},
      areas,
    });
    this._lastStates = this._hass.states ?? {};
  }

  _postStateChanged(entityId, state) {
    this._postToIframe({
      type: "ha-panel-state-changed",
      entityId,
      state: state ?? null,
    });
  }

  _syncToIframe() {
    if (!this._hass || !this._iframe?.contentWindow) return;

    this._postContext();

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

    for (const entityId of changedIds) {
      this._postStateChanged(entityId, currentStates[entityId] ?? null);
    }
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
          error: error instanceof Error ? error.message : "The Home Assistant API request failed.",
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
- Iframe -> parent:
  - `ha-panel-ready`
  - `ha-panel-request-sync`
  - `ha-panel-call-service`
  - `ha-panel-call-api`

The bridge accepts messages only from the `contentWindow` of the iframe and from the same origin, and validates request ID, domain, service, payload and an allowlist of the WebSocket types actually used. Identity and roles are not accepted from the parent payload: the dashboard requests them with `auth/current_user`, leaving Home Assistant the final authority. Timeouts and request/response correlation remain mandatory even if the browser and the parent are controlled by the same user.

## Heartbeat and bridge loss

The dashboard also uses `ha-panel-request-sync` as a same-origin heartbeat. If the parent does not respond:

- after 20 seconds the state moves to `reconnecting`;
- after 40 seconds it moves to `offline`;
- the last snapshot stays visible but all commands are blocked;
- the first new snapshot brings the state back to `connected` without reopening the setup.

The bridge never turns a loss of connection into an OAuth error: authentication remains the responsibility of the Home Assistant session hosting the panel.
