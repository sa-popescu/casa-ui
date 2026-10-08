import { useSyncExternalStore } from 'react';
import type { HassEntities, HassEntity } from 'home-assistant-js-websocket';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { createSharedHouseConfiguration } from '../../services/dashboardConfigurationRepository';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../services/dashboardStorage';
import type { HaConnectionStatus } from '../../services/haConnectionState';
import { mapHassEntitiesToMock } from '../../services/haLive';
import { createHaEntityStore, type HaEntityStore } from '../../services/haEntityStore';
import type { HaRegistryKind } from '../../services/haRegistryService';
import { DIRECT_TRANSPORT_CAPABILITIES, panelTransportCapabilities } from '../../services/haTransport';
import {
  createFakeSharedDocumentServer,
  type FakeSharedDocumentServer,
} from '../../services/haSharedDocuments.fixture';

/**
 * A small, invented home for the MainBoard smoke test, and a fake Home
 * Assistant that answers the panel bridge the way the real one does.
 *
 * The test mocks the connection hooks at their module boundary and hands
 * MainBoard `useFakePanelBridgeConnection` instead, so everything above the
 * transport (registries, the Home generator, persistence, commands) runs as it
 * does in the panel. None of these names belong to a real installation.
 */

export const FIXTURE_HASS_URL = 'http://homeassistant.test:8123';

export const FIXTURE_USER = {
  id: 'user-owner',
  name: 'Alex Morgan',
  is_owner: true,
  is_admin: true,
  credentials: [],
  mfa_modules: [],
};

export const FIXTURE_AREAS: HaArea[] = [
  { area_id: 'living_room', name: 'Living room', floor_id: null },
  { area_id: 'kitchen', name: 'Kitchen', floor_id: null },
  { area_id: 'bedroom', name: 'Bedroom', floor_id: null },
  { area_id: 'hallway', name: 'Hallway', floor_id: null },
];

type FixtureDevice = { id: string; name: string; area_id: string; manufacturer: string; model: string };

const FIXTURE_DEVICES: FixtureDevice[] = [
  { id: 'device-ceiling-lamp', name: 'Ceiling lamp', area_id: 'living_room', manufacturer: 'Acme', model: 'Bulb 1' },
  { id: 'device-television', name: 'Television', area_id: 'living_room', manufacturer: 'Acme', model: 'Screen 55' },
  { id: 'device-climate-sensor', name: 'Climate sensor', area_id: 'living_room', manufacturer: 'Acme', model: 'Sense 2' },
  { id: 'device-kettle', name: 'Kettle', area_id: 'kitchen', manufacturer: 'Acme', model: 'Plug 3' },
  { id: 'device-air-conditioner', name: 'Air conditioner', area_id: 'bedroom', manufacturer: 'Acme', model: 'Cool 9' },
  { id: 'device-alarm', name: 'Alarm panel', area_id: 'hallway', manufacturer: 'Acme', model: 'Guard 1' },
];

type FixtureEntity = { entity_id: string; device_id: string; platform: string; original_device_class?: string };

const FIXTURE_ENTITIES: FixtureEntity[] = [
  { entity_id: 'light.ceiling_lamp', device_id: 'device-ceiling-lamp', platform: 'demo' },
  { entity_id: 'media_player.television', device_id: 'device-television', platform: 'demo' },
  {
    entity_id: 'sensor.living_room_temperature',
    device_id: 'device-climate-sensor',
    platform: 'demo',
    original_device_class: 'temperature',
  },
  { entity_id: 'switch.kettle', device_id: 'device-kettle', platform: 'demo' },
  { entity_id: 'climate.air_conditioner', device_id: 'device-air-conditioner', platform: 'demo' },
  // An alarm panel gives the home a Security page.
  { entity_id: 'alarm_control_panel.home_alarm', device_id: 'device-alarm', platform: 'demo' },
];

// Fixed timestamps keep every run identical.
const FIXED_TIME = '2026-01-15T08:00:00.000Z';

function entity(entityId: string, state: string, attributes: Record<string, unknown>): HassEntity {
  return {
    entity_id: entityId,
    state,
    attributes,
    last_changed: FIXED_TIME,
    last_updated: FIXED_TIME,
    context: { id: `context-${entityId}`, parent_id: null, user_id: null },
  };
}

export function createFixtureStates(): HassEntities {
  const states: HassEntity[] = [
    entity('light.ceiling_lamp', 'on', {
      friendly_name: 'Ceiling lamp',
      brightness: 180,
      color_mode: 'brightness',
      supported_color_modes: ['brightness'],
      supported_features: 0,
    }),
    entity('media_player.television', 'off', {
      friendly_name: 'Television',
      supported_features: 128 | 256 | 1 | 16384,
    }),
    entity('sensor.living_room_temperature', '21.5', {
      friendly_name: 'Living room temperature',
      device_class: 'temperature',
      state_class: 'measurement',
      unit_of_measurement: '°C',
    }),
    entity('switch.kettle', 'off', { friendly_name: 'Kettle' }),
    entity('climate.air_conditioner', 'cool', {
      friendly_name: 'Air conditioner',
      hvac_modes: ['off', 'cool', 'heat', 'auto'],
      current_temperature: 24,
      temperature: 22,
      min_temp: 16,
      max_temp: 30,
      target_temp_step: 0.5,
      supported_features: 1 | 128 | 256,
    }),
    entity('alarm_control_panel.home_alarm', 'disarmed', {
      friendly_name: 'Home alarm',
      code_format: null,
      code_arm_required: false,
      supported_features: 1 | 2,
    }),
    entity('weather.home', 'sunny', { friendly_name: 'Home', temperature: 18, humidity: 40 }),
    entity('person.alex_morgan', 'home', { friendly_name: 'Alex Morgan', user_id: FIXTURE_USER.id }),
    entity('person.sam_rivers', 'not_home', { friendly_name: 'Sam Rivers' }),
  ];
  return Object.fromEntries(states.map((state) => [state.entity_id, state]));
}

export type RecordedServiceCall = { domain: string; service: string; data: Record<string, unknown> };

type FakeHomeAssistant = {
  status: HaConnectionStatus;
  states: HassEntities;
  // The Casa UI integration's shared documents (casaui/config/get and set).
  sharedDocuments: FakeSharedDocumentServer;
  // Without the integration Home Assistant answers its commands "Unknown command.".
  integration: 'loaded' | 'missing';
  // What is left in the frontend system data: the dashboard reset marker.
  systemData: Record<string, unknown>;
  // Every frontend/get_system_data and set_system_data, in order.
  systemDataAccess: { type: string; key: string }[];
  userData: Record<string, unknown>;
  serviceCalls: RecordedServiceCall[];
  unansweredMessages: string[];
  // Bumped on every change, so the hook's snapshot changes with it.
  version: number;
  // What the panel bridge hands the board: the states, mapped, in a store.
  store: HaEntityStore;
};

// A house whose shared layout exists but is still empty, which the generator
// then fills from the registries. A fresh install has no layout at all
// (resetFakeHomeAssistant({ sharedHouse: 'none' })).
function createEmptySharedHouse() {
  return createSharedHouseConfiguration({
    updatedAt: FIXED_TIME,
    updatedByUserId: FIXTURE_USER.id,
    dashboard: {
      storageVersion: DASHBOARD_LAYOUT_STORAGE_VERSION,
      sections: [],
      widgets: [],
      widgetTypeLayoutOverrides: {},
      widgetLayoutOverrides: {},
      responsiveLayouts: {},
    },
    security: { alarmEntityId: null, visibleSensorEntityIds: null, visibleCameraEntityIds: null },
    rooms: { customRooms: [], hiddenEntitiesByRoom: {} },
  });
}

function syncStore(home: FakeHomeAssistant) {
  // The bridge keeps the last states while Home Assistant is offline.
  if (home.status === 'connected' || home.status === 'offline') {
    home.store.replace(mapHassEntitiesToMock(home.states, FIXTURE_HASS_URL, home.store.getRawSnapshot()));
  } else {
    home.store.clear();
  }
}

export type FakeHomeAssistantOptions = {
  /** 'empty-layout' (the default): a shared layout without cards. 'none': a fresh install. */
  sharedHouse?: 'empty-layout' | 'none';
  /** 'loaded' (the default), or 'missing': Home Assistant without the Casa UI integration. */
  integration?: 'loaded' | 'missing';
};

function createFakeHomeAssistant({
  sharedHouse = 'empty-layout',
  integration = 'loaded',
}: FakeHomeAssistantOptions = {}): FakeHomeAssistant {
  const home: FakeHomeAssistant = {
    status: 'connected',
    states: createFixtureStates(),
    sharedDocuments: createFakeSharedDocumentServer(
      sharedHouse === 'none' ? {} : { shared_house: createEmptySharedHouse() },
    ),
    integration,
    systemData: {},
    systemDataAccess: [],
    userData: {},
    serviceCalls: [],
    unansweredMessages: [],
    version: 0,
    store: createHaEntityStore(),
  };
  syncStore(home);
  return home;
}

let fakeHa = createFakeHomeAssistant();
const listeners = new Set<() => void>();
const registryListeners = new Set<(kind: HaRegistryKind) => void>();

function emitChange() {
  fakeHa = { ...fakeHa, version: fakeHa.version + 1 };
  syncStore(fakeHa);
  listeners.forEach((listener) => listener());
}

export function resetFakeHomeAssistant(options: FakeHomeAssistantOptions = {}) {
  fakeHa = createFakeHomeAssistant(options);
  registryListeners.clear();
  listeners.forEach((listener) => listener());
}

/** Home Assistant reporting that a registry changed, as the bridge forwards it. */
export function emitFakeRegistryEvent(kind: HaRegistryKind) {
  registryListeners.forEach((listener) => listener(kind));
}

/** The store the fake bridge feeds, for tests that watch it. */
export function getFakeStore(): HaEntityStore {
  return fakeHa.store;
}

function subscribeRegistryEvents(listener: (kind: HaRegistryKind) => void) {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}

export function setFakeConnectionStatus(status: HaConnectionStatus) {
  fakeHa.status = status;
  emitChange();
}

export function getRecordedServiceCalls(): readonly RecordedServiceCall[] {
  return fakeHa.serviceCalls;
}

/** The shared house document the fake Home Assistant holds, or null. */
export function getStoredSharedHouse(): unknown {
  return fakeHa.sharedDocuments.value('shared_house');
}

/** Every frontend system data key the board read or wrote, with the command. */
export function getSystemDataAccess(): readonly { type: string; key: string }[] {
  return fakeHa.systemDataAccess;
}

export function getUnansweredMessages(): readonly string[] {
  return fakeHa.unansweredMessages;
}

// Enough of Home Assistant's behaviour for a command to be confirmed by the
// state it produces, the way the dev harness does it.
function applyService(domain: string, service: string, data: Record<string, unknown>) {
  const ids = ([] as unknown[]).concat(data.entity_id ?? []).filter((id): id is string => typeof id === 'string');
  let changed = false;
  for (const entityId of ids) {
    const current = fakeHa.states[entityId];
    if (!current) continue;
    let nextState = current.state;
    if (service === 'turn_on') nextState = domain === 'climate' ? 'cool' : 'on';
    else if (service === 'turn_off') nextState = 'off';
    else if (service === 'toggle') nextState = current.state === 'on' ? 'off' : 'on';
    else continue;
    fakeHa.states = {
      ...fakeHa.states,
      [entityId]: { ...current, state: nextState, last_changed: FIXED_TIME, last_updated: FIXED_TIME },
    };
    changed = true;
  }
  if (changed) emitChange();
}

async function callService(domain: string, service: string, serviceData: Record<string, unknown>) {
  if (fakeHa.status !== 'connected') return false;
  fakeHa.serviceCalls.push({ domain, service, data: serviceData });
  applyService(domain, service, serviceData);
  return true;
}

function answer(message: Record<string, unknown>): unknown {
  const type = String(message.type);
  const key = typeof message.key === 'string' ? message.key : '';
  switch (type) {
    case 'auth/current_user':
      return FIXTURE_USER;
    case 'auth/list':
    case 'config/auth/list':
      return [FIXTURE_USER];
    case 'auth/sign_path':
      return { path: `${String(message.path)}?authSig=smoke-test` };
    case 'config/area_registry/list':
      return FIXTURE_AREAS;
    case 'config/floor_registry/list':
    case 'config/label_registry/list':
      return [];
    case 'config/entity_registry/list':
      return FIXTURE_ENTITIES.map((row) => ({
        ...row,
        area_id: null,
        name: null,
        original_name: null,
        disabled_by: null,
        hidden_by: null,
        entity_category: null,
      }));
    case 'config/device_registry/list':
      return FIXTURE_DEVICES.map((row) => ({ ...row, name_by_user: null, entry_type: null, disabled_by: null }));
    case 'get_services':
      return {};
    case 'casaui/config/get':
    case 'casaui/config/set':
      if (fakeHa.integration === 'missing') {
        throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
      }
      return fakeHa.sharedDocuments.handle(message);
    case 'frontend/get_system_data':
      fakeHa.systemDataAccess.push({ type, key });
      return { value: fakeHa.systemData[key] ?? null };
    case 'frontend/set_system_data':
      fakeHa.systemDataAccess.push({ type, key });
      fakeHa.systemData = { ...fakeHa.systemData, [key]: message.value };
      return null;
    case 'frontend/get_user_data':
      return { value: fakeHa.userData[key] ?? null };
    case 'frontend/set_user_data':
      fakeHa.userData = { ...fakeHa.userData, [key]: message.value };
      return null;
    case 'history/history_during_period':
      return {};
    case 'logbook/get_events':
      return [];
    case 'weather/get_forecasts':
      return {};
    case 'casaui/radio/stations':
      return { stations: [] };
    default:
      fakeHa.unansweredMessages.push(type);
      return null;
  }
}

async function callApi<TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
): Promise<TResponse | null> {
  if (fakeHa.status !== 'connected') {
    if (options?.throwOnError) throw new Error('Home Assistant is not connected');
    return null;
  }
  return answer(message) as TResponse;
}

async function callRest<TResponse = unknown>(): Promise<TResponse> {
  throw new Error('The smoke test has no REST channel');
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return fakeHa;
}

const noop = () => undefined;
const noopAsync = async () => undefined;

const BRIDGE_CAPABILITIES = [
  'shared_configuration',
  'app_configurations',
  'ha_connection',
  'batched_states',
  'live_areas',
  'registry_events',
];

const BRIDGE_TRANSPORT_CAPABILITIES = panelTransportCapabilities(BRIDGE_CAPABILITIES);

/** Stands in for useHaPanelBridgeConnection: Casa UI running inside the panel. */
export function useFakePanelBridgeConnection() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    kind: 'panel' as const,
    capabilities: BRIDGE_TRANSPORT_CAPABILITIES,
    isManagedByParent: true,
    bridgeProtocolVersion: 3,
    bridgeCapabilities: BRIDGE_CAPABILITIES,
    locale: 'en',
    supportsSharedConfiguration: true,
    supportsAppConfigurations: true,
    supportsAutomationConfig: false,
    supportsWebrtcSigning: false,
    supportsRadioStream: false,
    supportsRegistryEvents: true,
    subscribeRegistryEvents,
    hassUrl: FIXTURE_HASS_URL,
    status: snapshot.status,
    error: null,
    store: snapshot.store,
    haAreas: FIXTURE_AREAS,
    connect: noopAsync,
    disconnect: noop,
    callService,
    callApi,
    callRest,
  };
}

/** Stands in for useHaLiveConnection: the direct websocket, unused inside the panel. */
const idleStore = createHaEntityStore();

export function useIdleLiveConnection() {
  return {
    kind: 'direct' as const,
    capabilities: DIRECT_TRANSPORT_CAPABILITIES,
    status: 'disconnected' as HaConnectionStatus,
    error: null,
    store: idleStore,
    haAreas: [] as HaArea[],
    supportsRegistryEvents: true,
    subscribeRegistryEvents: () => noop,
    connect: noopAsync,
    disconnect: noop,
    callService: async () => false,
    callApi: async () => null,
    callRest: callRest,
  };
}
