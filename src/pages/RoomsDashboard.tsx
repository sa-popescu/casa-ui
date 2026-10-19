import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Blinds,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Fan,
  Gauge,
  House,
  Layers,
  Lightbulb,
  ListChecks,
  Lock,
  Move,
  Music2,
  Pencil,
  Play,
  Plus,
  Power,
  Save,
  Search,
  Thermometer,
  Trash2,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';
import { GRID_ENGINE_BREAKPOINTS } from '../components/dashboard/gridBreakpoints';
import type { GridEngineBreakpoint } from '../components/dashboard/dashboardBreakpointConfig';
import { RoomSensorStrip, type RoomSensorStripItem } from '../components/rooms/RoomSensorStrip';
import { disambiguateEntityLabels, resolveEntityReading } from '../services/roomReadings';
import {
  formatLockoutRemaining,
  LOCKOUT_HOLD_DOMAINS,
  LOCKOUT_TIMER_DOMAINS,
  resolveLightLockoutBinding,
  resolveLockoutRemainingMs,
  isLockoutHoldActive,
  suggestLockoutCandidates,
  type LockoutBinding,
} from '../services/lightLockouts';
import { useLightLockouts } from '../hooks/useLightLockouts';
import GlassDropdown, { type GlassDropdownOption } from '../components/ui/GlassDropdown';
import GlassLoader from '../components/ui/GlassLoader';
import GlassModal from '../components/ui/GlassModal';
import GlassBottomSheet from '../components/ui/GlassBottomSheet';
import { DetailSheet, SectionHeader, StatusChip, Switch, Tile, TileGrid } from '../components/compact';
import { TileFor, type TileActions } from '../compact/home/CompactHome';
import type { HomeTile } from '../compact/home/homeViewModel';
import { describeTile, type TileConnection } from '../compact/home/tileModel';
import { getFloorIcon } from '../compact/rooms/floorIcon';
import {
  buildRoomTileWidget,
  isRoomTileWide,
  resolveRoomTileKind,
  selectRoomActionAppliances,
  selectRoomOtherEntityIds,
  type RoomRegistryEntity,
} from '../compact/rooms/roomTileModel';
import { MAINTENANCE_BUTTON_CLASSES } from '../compact/detail/relatedEntities';
import { buildCameraCardModel } from '../components/widgets/cameraCardModel';
import CameraViewer from '../components/camera/CameraViewer';
import { useDeviceDetailEnvironment } from '../compact/detail/DeviceDetailContext';
import { RoomSwitcher } from '../compact/rooms/RoomSwitcher';
import { RoomDevicePanels, roomPanelColumns, roomPanelKind, type RoomAmbientSensors } from '../compact/rooms/RoomDevicePanels';
import { PageActivityButton } from '../compact/shell/ShellActivity';
import type { CameraPtzDirection } from '../components/camera/CameraPtzJoystick';
import { useRoomProperties } from '../hooks/useRoomProperties';
import type { RoomProperty } from '../services/roomProperties';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from '../services/safeStorage';
import type { HaArea } from '../hooks/useHaLiveConnection';
import type { Widget } from '../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import { normalizeMediaPlayerStateKey } from '../utils/mediaPlayerState';
import { useRoomsTranslations, type RoomsTranslator } from '../i18n/roomsTranslations';
import { isEntityUnavailable } from '../services/entityAvailability';
import { isPhoneAppSensor, pickOneEntityPerDevice } from '../services/roomEntityPolicy';
import { useSharedPresentationSetting } from '../hooks/useSharedPresentationSetting';
import {
  ROOMS_HIDDEN_ENTITIES_ADOPTION_MARKER_KEY,
  applyHiddenEntitiesByRoomPatch,
  diffHiddenEntitiesByRoom,
  isHiddenEntitiesByRoomEmpty,
  isSameHiddenEntitiesByRoom,
  toSharedSettingPublishResult,
} from '../services/sharedPresentationSettings';
import { useI18n } from '../i18n/I18nProvider';
import '../compact/rooms/rooms.css';
import { toFiniteNumber } from '../utils/values';
import { cn } from '../utils/cn';

const CUSTOM_ROOMS_STORAGE_KEY = 'ha.dashboard.rooms.customRooms.v1';
const ACTIVE_ROOM_STORAGE_KEY = 'ha.dashboard.rooms.activeRoomId.v1';
const ROOM_ENTITY_VISIBILITY_STORAGE_KEY = 'ha.dashboard.rooms.hiddenEntitiesByRoom.v1';

const ROOM_ID_CUSTOM_PREFIX = 'custom:';
/** Sentinel option in the "move this floor" dropdown; never a property id. */
const NEW_PROPERTY_OPTION_ID = '__new_property__';
const ROOM_MODAL_INPUT_CLASS =
  'ui-input min-h-10 w-full rounded-xl px-4 py-2.5 text-sm transition-all focus:outline-none';
const ROOM_MODAL_SECONDARY_BUTTON_CLASS =
  'ui-button min-h-11 px-5 text-xs font-semibold active:scale-95 disabled:cursor-wait disabled:opacity-60';
const ROOM_FORM_INPUT_CLASS = 'ui-input cx-rooms-input';
const ROOM_TITLE_DRAG_THRESHOLD_PX = 8;
/**
 * How many tiles a section shows before it offers the rest. Four rows on a
 * phone; the section says how many it holds and opens in place.
 */
const ROOM_TILE_PREVIEW_LIMIT = 8;
/**
 * How many sensor rows the strip shows before it offers the rest. A strip row
 * is a fraction of a tile's height, so the cap can be higher than the tiles'.
 */
const ROOM_SENSOR_STRIP_LIMIT_BY_BREAKPOINT: Record<GridEngineBreakpoint, number> = {
  '2xl': 24,
  xl: 24,
  lg: 18,
  md: 18,
  sm: 12,
  xs: 12,
};
/** How many candidates a lockout picker lists, best name overlap first. */
const LOCKOUT_PICKER_LIMIT = 40;
const EMPTY_FLOOR_DRAFT: FloorDraft = {
  name: '',
  aliases: '',
  level: '',
};
const EMPTY_AREA_CREATION_DRAFT: AreaCreationDraft = {
  floorId: '',
  icon: '',
  aliases: '',
  picture: '',
  temperatureEntityId: '',
  humidityEntityId: '',
};

export type RoomTab = {
  id: string;
  name: string;
  source: 'ha' | 'custom';
};

export type CustomRoomRecord = {
  id: string;
  name: string;
  createdAt: number;
};

export type RoomEntityBuckets = {
  lights: string[];
  climates: string[];
  fans: string[];
  locks: string[];
  medias: string[];
  switches: string[];
  sensors: string[];
  covers: string[];
  cameras: string[];
  weathers: string[];
  others: string[];
};

type HaAreaCreateResult = {
  area_id?: unknown;
  name?: unknown;
  aliases?: unknown;
  floor_id?: unknown;
  humidity_entity_id?: unknown;
  icon?: unknown;
  picture?: unknown;
  temperature_entity_id?: unknown;
};

type HaFloorEntry = {
  floor_id: string;
  name: string;
  aliases?: string[];
  level?: number | null;
  icon?: string | null;
};

type FloorDraft = {
  name: string;
  aliases: string;
  level: string;
};

type FloorAction = 'saving' | 'deleting' | 'reordering';

type PointerDragState = {
  pointerId: number;
  startX: number;
  scrollLeft: number;
  didMove: boolean;
};

type AreaCreationDraft = {
  floorId: string;
  icon: string;
  aliases: string;
  picture: string;
  temperatureEntityId: string;
  humidityEntityId: string;
};

type AreaEditDraft = AreaCreationDraft & {
  name: string;
};

type HaRegistryEntityEntry = {
  entityId: string;
  deviceId: string | null;
  areaId: string | null;
  name: string | null;
  originalName: string | null;
  disabledBy: string | null;
  hiddenBy: string | null;
  platform: string | null;
  entityCategory: string | null;
};

type HaRegistryDeviceEntry = {
  id: string;
  areaId: string | null;
  name: string;
  nameByUser: string | null;
  manufacturer: string | null;
  model: string | null;
};

type RegistrySnapshot = {
  entityAreaByEntityId: Record<string, string>;
  registryEntities: HaRegistryEntityEntry[];
  registryDevices: HaRegistryDeviceEntry[];
};

type RoomEditTarget = {
  id: string;
  source: 'custom' | 'ha';
};

type RoomSectionEditTarget = {
  id: string;
  label: string;
  entityIds: string[];
};

type RoomSectionDeviceTarget = {
  id: string;
  kind: 'device' | 'entity';
  deviceId?: string;
  entityIds: string[];
  entities: RoomSectionDeviceEntityTarget[];
  name: string;
  deviceName: string;
  subtitle: string;
  areaId: string | null;
  domains: string[];
};

type RoomSectionDeviceEntityTarget = {
  entityId: string;
  name: string;
  domain: string;
  status: string;
  isVisible: boolean;
};

// What the section editor shows: its devices, the devices it can add, or the
// rooms the selected devices can move to.
type SectionEditorPane = 'list' | 'add' | 'move';

// A room section as the page draws it: its tiles, what its editor lists, and
// what it holds back.
type RoomSectionView = {
  id: string;
  label: string;
  tiles: HomeTile[];
  editEntityIds: string[];
  unavailableCount: number;
  hiddenCount: number;
  emptyTitle: string;
  emptyDescription: string;
};

type RoomDeleteCandidate = {
  id: string;
  name: string;
  source: 'custom' | 'ha';
};

type HiddenRoomEntitiesByRoom = Record<string, string[]>;

type RoomsDashboardProps = {
  // Opens a device's full detail (the lock panel asks for its code there).
  onOpenEntity?: (entityId: string) => void;
  // The tile's icon: the same command path Home's tiles use.
  onToggleTile?: (widget: Widget) => void;
  onClimateStep?: (widget: Widget, nextSetpoint: number) => void;
  // Locks an unlocked lock from its tile. Unlocking always goes through the detail.
  onLockTile?: (widget: Widget) => void;
  isEditMode?: boolean;
  suppressBrowserNavigation?: boolean;
  navigationRoute?: string;
  isLoading?: boolean;
  haConnected: boolean;
  canManageRooms?: boolean;
  haAreas: HaArea[];
  haStates: HaEntityStateMap;
  onCallService?: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
  ) => Promise<boolean>;
  onCallApi?: (
    message: Record<string, unknown>,
    // `throwOnError` is what the shared app configuration document needs to
    // tell a rejected write apart from an empty one.
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<unknown | null>;
  cameraPtzEntityIds?: string[];
  onCameraPtzMove?: (entityId: string, direction: CameraPtzDirection) => void;
  onCameraPtzStop?: (entityId: string) => void;
  // A room opened from Home. It wins over the room remembered from last time.
  requestedRoomId?: string | null;
  // The devices hidden in each room, from Home Assistant's shared house
  // configuration: undefined when the host does not provide it, null while
  // it is out of reach. `onPublishHiddenEntitiesByRoom` writes a change to it.
  sharedHiddenEntitiesByRoom?: HiddenRoomEntitiesByRoom | null;
  onPublishHiddenEntitiesByRoom?: (
    update: (current: HiddenRoomEntitiesByRoom) => HiddenRoomEntitiesByRoom,
  ) => Promise<unknown>;
  // Home Assistant's entity, device and floor registries, as the board's
  // registry service keeps them; Rooms reads them and never fetches its own.
  registries?: RoomsRegistries;
  // Asks for the registries again after Rooms moved devices.
  onRefreshRegistries?: () => Promise<void>;
};

export type RoomsRegistryState = { loaded: boolean; payload: unknown };

export type RoomsRegistries = {
  entity: RoomsRegistryState;
  device: RoomsRegistryState;
  floor: RoomsRegistryState;
};

const GRID_BREAKPOINT_ORDER: GridEngineBreakpoint[] = ['2xl', 'xl', 'lg', 'md', 'sm', 'xs'];

function parseDelimitedList(value: string) {
  return value
    .split(/[,;\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function trimToNull(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseOptionalInteger(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : undefined;
}

function resolveGridBreakpointFromWidth(width: number): GridEngineBreakpoint {
  return (
    GRID_BREAKPOINT_ORDER.find((breakpoint) => width >= GRID_ENGINE_BREAKPOINTS[breakpoint]) ?? 'xs'
  );
}

function useGridEngineBreakpoint() {
  const [breakpoint, setBreakpoint] = React.useState<GridEngineBreakpoint>(() => {
    if (typeof window === 'undefined') {
      return 'xl';
    }
    return resolveGridBreakpointFromWidth(window.innerWidth);
  });

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleResize = () => {
      setBreakpoint(resolveGridBreakpointFromWidth(window.innerWidth));
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return breakpoint;
}

function toTitleCase(value: string) {
  return value
    .split('_')
    .map((token) => (token ? `${token.charAt(0).toUpperCase()}${token.slice(1)}` : token))
    .join(' ');
}

function normalizeRoomName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

function buildAreaEditDraft(area: HaArea): AreaEditDraft {
  return {
    name: area.name,
    floorId: area.floor_id ?? '',
    icon: area.icon ?? '',
    aliases: area.aliases?.join(', ') ?? '',
    picture: area.picture ?? '',
    temperatureEntityId: area.temperature_entity_id ?? '',
    humidityEntityId: area.humidity_entity_id ?? '',
  };
}

function buildFloorDraft(floor: HaFloorEntry): FloorDraft {
  return {
    name: floor.name,
    aliases: floor.aliases?.join(', ') ?? '',
    level: typeof floor.level === 'number' ? `${floor.level}` : '',
  };
}

const ROOMS_GRID_GAP_PX = 24;

/*
 * On a wide screen the sections stack inside three columns (comfort | sensors,
 * lights and switches | security and media), each one a plain vertical stack,
 * so a tall section never leaves a hole beside a short one. Below 1280px the
 * comfort and security columns share the left side. A phone renders the
 * sections one after the other instead (see `mobileSectionOrder`).
 */
// `hasPanels`: the room's appliances and readings take a row of their own
// under the header (see RoomDevicePanels); without them the row is left out,
// so no gap stands in for it. `hasComfortColumn`: the first column (comfort
// devices and the others) is left out when the panels took all it had.
function getRoomsGridStructure(isWide: boolean, hasPanels = false, hasComfortColumn = true): React.CSSProperties {
  const panelsRow = hasPanels ? 'auto ' : '';
  if (isWide) {
    const span = hasComfortColumn ? 3 : 2;
    return {
      display: 'grid',
      gridTemplateColumns: hasComfortColumn
        ? 'minmax(16rem,1fr) minmax(0,1.7fr) minmax(16rem,1fr)'
        : 'minmax(0,1.7fr) minmax(16rem,1fr)',
      gridTemplateRows: `auto ${panelsRow}auto`,
      alignItems: 'start',
      gap: `${ROOMS_GRID_GAP_PX}px`,
      gridTemplateAreas: `
        "${Array(span).fill('header').join(' ')}"
        ${hasPanels ? `"${Array(span).fill('panels').join(' ')}"` : ''}
        "${hasComfortColumn ? 'col_a ' : ''}col_b col_c"
      `,
    };
  }
  return {
    display: 'grid',
    gridTemplateColumns: 'minmax(17rem,1fr) minmax(0,1.6fr)',
    // The last row is flexible, so the tall middle column stretches it
    // and the comfort column keeps its natural height with no hole.
    gridTemplateRows: hasComfortColumn ? `auto ${panelsRow}auto 1fr` : `auto ${panelsRow}1fr`,
    alignItems: 'start',
    gap: `${ROOMS_GRID_GAP_PX}px`,
    gridTemplateAreas: `
      "header header"
      ${hasPanels ? '"panels panels"' : ''}
      ${hasComfortColumn ? '"col_a  col_b"' : ''}
      "col_c  col_b"
    `,
  };
}

function isSecurityAlertEntity(entityId: string, entity?: HaEntityState) {
  const domain = entityId.split('.')[0];
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const deviceClass = `${entity?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  const name = `${entity?.rawAttributes?.friendly_name ?? entityId}`.toLowerCase();
  const isSecuritySignal =
    domain === 'alarm_control_panel' ||
    ['motion', 'occupancy', 'presence', 'problem', 'safety', 'tamper'].includes(deviceClass) ||
    ['allarme', 'motion', 'movimento', 'occupancy', 'presenza', 'tamper'].some((token) => name.includes(token));

  if (!isSecuritySignal) {
    return false;
  }
  return ['on', 'open', 'detected', 'active', 'triggered', 'problem', 'unlocked'].includes(state);
}

function getEntityFriendlyName(entityId: string, state?: HaEntityState) {
  const friendly = state?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim().length > 0) {
    return friendly.trim();
  }
  const fallback = entityId.split('.').at(1) ?? entityId;
  return toTitleCase(fallback);
}

function isAreaSensorEntityCandidate(entityId: string, state: HaEntityState | undefined, kind: 'temperature' | 'humidity') {
  const domain = entityId.split('.')[0];
  if (domain !== 'sensor') {
    return false;
  }
  const deviceClass = `${state?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  const unit = `${state?.unit ?? state?.rawAttributes?.unit_of_measurement ?? ''}`.trim().toLowerCase();
  const normalizedEntityId = entityId.toLowerCase();
  if (kind === 'temperature') {
    return deviceClass === 'temperature' || ['c', 'f', '°c', '°f'].includes(unit) || normalizedEntityId.includes('temperature');
  }
  return deviceClass === 'humidity' || unit === '%' || normalizedEntityId.includes('humidity');
}

// Domains the main sections draw; everything else with a tile goes to the
// room's other devices.
const MAIN_SECTION_DOMAINS = new Set([
  'light',
  'switch',
  'input_boolean',
  'climate',
  'fan',
  'media_player',
  'sensor',
  'binary_sensor',
  'lock',
  'camera',
]);

function formatDomainLabel(domain: string, rt: RoomsTranslator) {
  if (domain === 'media_player') return rt('domainMedia');
  if (domain === 'binary_sensor' || domain === 'sensor') return rt('domainSensor');
  if (domain === 'input_boolean' || domain === 'switch') return rt('domainSwitch');
  if (domain === 'light') return rt('domainLight');
  if (domain === 'climate') return rt('domainClimate');
  if (domain === 'fan') return rt('domainFan');
  if (domain === 'lock') return rt('domainLock');
  if (domain === 'camera') return rt('domainCamera');
  if (domain === 'cover') return rt('domainCover');
  if (domain === 'weather') return rt('domainWeather');
  if (domain === 'scene') return rt('domainScene');
  return toTitleCase(domain);
}

function iconForDomain(domain: string): LucideIcon {
  if (domain === 'light') return Lightbulb;
  if (domain === 'climate') return Thermometer;
  if (domain === 'media_player') return Music2;
  if (domain === 'switch' || domain === 'input_boolean') return Power;
  if (domain === 'fan') return Fan;
  if (domain === 'sensor' || domain === 'binary_sensor') return Gauge;
  if (domain === 'lock') return Lock;
  if (domain === 'camera') return Video;
  if (domain === 'cover') return Blinds;
  if (domain === 'scene' || domain === 'script') return Play;
  return Layers;
}

function translateEntityStateValue(domain: string, value: string, rt: RoomsTranslator) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'unavailable') return rt('unavailable');
  if (normalized === 'unknown') return rt('unknown');
  if (domain === 'light') {
    if (normalized === 'on') return rt('stateOnFeminine');
    if (normalized === 'off') return rt('stateOffFeminine');
  }
  if (domain === 'switch' || domain === 'input_boolean') {
    if (normalized === 'on') return rt('stateOnMasculine');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  // Masculine, to agree with the noun every locale uses for the domain:
  // Ventilatore, Ventilateur, Ventilator.
  if (domain === 'fan') {
    if (normalized === 'on') return rt('stateOnMasculine');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  if (domain === 'media_player') {
    const mediaState = normalizeMediaPlayerStateKey(value);
    const mediaStateKeys = { playing: 'statePlaying', paused: 'statePaused', idle: 'stateInactive', buffering: 'stateBuffering', on: 'stateOnMasculine', off: 'stateOffMasculine', standby: 'stateStandby', unavailable: 'unavailable', unknown: 'unknown' } as const;
    return rt(mediaStateKeys[mediaState]);
  }
  if (domain === 'cover') {
    if (normalized === 'open') return rt('stateOpen');
    if (normalized === 'closed') return rt('stateClosed');
    if (normalized === 'opening') return rt('stateOpening');
    if (normalized === 'closing') return rt('stateClosing');
  }
  if (domain === 'lock') {
    if (normalized === 'locked') return rt('stateLocked');
    if (normalized === 'unlocked') return rt('stateUnlocked');
    if (normalized === 'open') return rt('stateOpen');
  }
  if (domain === 'binary_sensor') {
    if (normalized === 'on') return rt('stateActive');
    if (normalized === 'off') return rt('stateInactive');
  }
  if (domain === 'climate') {
    if (normalized === 'heat') return rt('stateHeating');
    if (normalized === 'cool') return rt('stateCooling');
    if (normalized === 'dry') return rt('stateDrying');
    if (normalized === 'fan_only') return rt('stateFanOnly');
    if (normalized === 'auto') return rt('stateAutomatic');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  return null;
}

function formatEntityStateLabel(entityId: string, entity: HaEntityState | undefined, rt: RoomsTranslator) {
  const domain = entityId.split('.')[0]!;
  const stateLabel = `${entity?.stateLabel ?? ''}`.trim();
  const rawState = `${entity?.state ?? ''}`.trim();
  const translatedStateLabel = translateEntityStateValue(domain, stateLabel, rt);
  if (translatedStateLabel) {
    return translatedStateLabel;
  }
  const translatedRawState = translateEntityStateValue(domain, rawState, rt);
  if (translatedRawState) {
    return translatedRawState;
  }
  if (stateLabel) {
    return stateLabel;
  }
  if (domain === 'media_player') {
    const title = `${entity?.mediaTitle ?? entity?.nowPlaying ?? ''}`.trim();
    const artist = `${entity?.mediaArtist ?? ''}`.trim();
    if (title && artist) {
      return `${title} - ${artist}`;
    }
    if (title) {
      return title;
    }
  }
  const secondary = `${entity?.secondary ?? ''}`.trim();
  if (secondary) {
    return secondary;
  }
  const numericValue = getEntityNumericValue(entity);
  const unit = `${entity?.unit ?? entity?.rawAttributes?.unit_of_measurement ?? ''}`.trim();
  if (numericValue !== undefined) {
    const formattedValue = Number.isInteger(numericValue) ? `${numericValue}` : numericValue.toFixed(1);
    return unit ? `${formattedValue} ${unit}` : formattedValue;
  }
  if (!rawState) {
    return rt('stateUnavailable');
  }
  return toTitleCase(rawState);
}

function hasDistinctDeviceName(target: RoomSectionDeviceTarget) {
  return target.deviceName.trim().toLowerCase() !== target.name.trim().toLowerCase();
}

function formatGroupTitle(value: string) {
  const normalized = value.trim();
  return normalized ? `${normalized.charAt(0).toLocaleUpperCase()}${normalized.slice(1)}` : normalized;
}

function doesEntityMatchRoomSection(entityId: string, sectionId: string) {
  const domain = entityId.split('.')[0]!;
  if (sectionId === 'lights') {
    return domain === 'light';
  }
  if (sectionId === 'switches') {
    return domain === 'switch' || domain === 'input_boolean';
  }
  // A fan is a comfort device, which is where Home Assistant's own area cards
  // put it, so it belongs to the climate section rather than the switch one.
  if (sectionId === 'clima') {
    return domain === 'climate' || domain === 'fan';
  }
  if (sectionId === 'media') {
    return domain === 'media_player';
  }
  if (sectionId === 'sensors') {
    return domain === 'sensor' || domain === 'binary_sensor';
  }
  if (sectionId === 'security') {
    return domain === 'lock' || domain === 'camera';
  }
  if (sectionId === 'accessories') {
    return !MAIN_SECTION_DOMAINS.has(domain) && resolveRoomTileKind(entityId) !== null;
  }
  return true;
}

function resolveRoomSensorStripLimit(breakpoint: GridEngineBreakpoint) {
  return ROOM_SENSOR_STRIP_LIMIT_BY_BREAKPOINT[breakpoint] ?? ROOM_TILE_PREVIEW_LIMIT;
}

function parseCustomRooms(raw: string | null): CustomRoomRecord[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') {
          return null;
        }
        const id =
          typeof (entry as { id?: unknown }).id === 'string'
            ? (entry as { id: string }).id.trim()
            : '';
        const name =
          typeof (entry as { name?: unknown }).name === 'string'
            ? normalizeRoomName((entry as { name: string }).name)
            : '';
        const createdAtRaw = (entry as { createdAt?: unknown }).createdAt;
        const createdAt =
          typeof createdAtRaw === 'number' && Number.isFinite(createdAtRaw)
            ? createdAtRaw
            : Date.now();
        if (!id || !name) {
          return null;
        }
        return {
          id: id.startsWith(ROOM_ID_CUSTOM_PREFIX) ? id : `${ROOM_ID_CUSTOM_PREFIX}${id}`,
          name,
          createdAt,
        } satisfies CustomRoomRecord;
      })
      .filter((entry): entry is CustomRoomRecord => entry !== null);
  } catch {
    return [];
  }
}

function readStoredCustomRooms() {
  return parseCustomRooms(safeGetItem(getSafeStorage(), CUSTOM_ROOMS_STORAGE_KEY));
}

function readStoredActiveRoomId() {
  const raw = safeGetItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY);
  return typeof raw === 'string' ? raw.trim() : '';
}

function parseHiddenRoomEntitiesByRoom(raw: string | null): HiddenRoomEntitiesByRoom {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.entries(parsed as Record<string, unknown>).reduce<HiddenRoomEntitiesByRoom>((acc, [roomId, value]) => {
      const normalizedRoomId = roomId.trim();
      if (!normalizedRoomId || !Array.isArray(value)) {
        return acc;
      }
      const entityIds = uniqueStrings(value.filter((entry): entry is string => typeof entry === 'string'));
      if (entityIds.length > 0) {
        acc[normalizedRoomId] = entityIds;
      }
      return acc;
    }, {});
  } catch {
    return {};
  }
}

function readStoredHiddenRoomEntitiesByRoom() {
  return parseHiddenRoomEntitiesByRoom(
    safeGetItem(getSafeStorage(), ROOM_ENTITY_VISIBILITY_STORAGE_KEY),
  );
}

// The browser copy mirrors the house configuration, so this device still hides
// the right devices while Home Assistant is out of reach.
function writeStoredHiddenRoomEntitiesByRoom(value: HiddenRoomEntitiesByRoom) {
  safeSetItem(getSafeStorage(), ROOM_ENTITY_VISIBILITY_STORAGE_KEY, JSON.stringify(value));
}

function createEmptyBuckets(): RoomEntityBuckets {
  return {
    lights: [],
    climates: [],
    fans: [],
    locks: [],
    medias: [],
    switches: [],
    sensors: [],
    covers: [],
    cameras: [],
    weathers: [],
    others: [],
  };
}

function bucketEntityId(entityId: string, buckets: RoomEntityBuckets) {
  const domain = entityId.split('.')[0];
  if (domain === 'light') {
    buckets.lights.push(entityId);
    return;
  }
  if (domain === 'climate') {
    buckets.climates.push(entityId);
    return;
  }
  if (domain === 'fan') {
    buckets.fans.push(entityId);
    return;
  }
  if (domain === 'lock') {
    buckets.locks.push(entityId);
    return;
  }
  if (domain === 'media_player') {
    buckets.medias.push(entityId);
    return;
  }
  if (domain === 'switch' || domain === 'input_boolean') {
    buckets.switches.push(entityId);
    return;
  }
  if (domain === 'sensor' || domain === 'binary_sensor') {
    buckets.sensors.push(entityId);
    return;
  }
  if (domain === 'cover') {
    buckets.covers.push(entityId);
    return;
  }
  if (domain === 'camera') {
    buckets.cameras.push(entityId);
    return;
  }
  if (domain === 'weather') {
    buckets.weathers.push(entityId);
    return;
  }
  buckets.others.push(entityId);
}

function filterRoomEntityBuckets(
  buckets: RoomEntityBuckets,
  predicate: (entityId: string) => boolean,
): RoomEntityBuckets {
  return {
    lights: buckets.lights.filter(predicate),
    climates: buckets.climates.filter(predicate),
    fans: buckets.fans.filter(predicate),
    locks: buckets.locks.filter(predicate),
    medias: buckets.medias.filter(predicate),
    switches: buckets.switches.filter(predicate),
    sensors: buckets.sensors.filter(predicate),
    covers: buckets.covers.filter(predicate),
    cameras: buckets.cameras.filter(predicate),
    weathers: buckets.weathers.filter(predicate),
    others: buckets.others.filter(predicate),
  };
}

function getRoomSectionEntityIds(sectionId: string, buckets: RoomEntityBuckets) {
  if (sectionId === 'lights') {
    return buckets.lights;
  }
  if (sectionId === 'switches') {
    return buckets.switches;
  }
  if (sectionId === 'clima') {
    return [...buckets.climates, ...buckets.fans];
  }
  if (sectionId === 'media') {
    return buckets.medias;
  }
  if (sectionId === 'sensors') {
    return buckets.sensors;
  }
  if (sectionId === 'security') {
    return [...buckets.locks, ...buckets.cameras];
  }
  if (sectionId === 'accessories') {
    return uniqueStrings([
      ...buckets.covers,
      ...buckets.others.filter((entityId) => !entityId.startsWith('automation.')),
    ]);
  }
  return [];
}

function isEntityOn(entityId: string, entity?: HaEntityState) {
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const domain = entityId.split('.')[0];
  if (domain === 'media_player') {
    return !['off', 'idle', 'standby', 'unavailable', 'unknown'].includes(state);
  }
  if (domain === 'lock') {
    return state === 'unlocked' || state === 'open';
  }
  if (typeof entity?.toggleOn === 'boolean') {
    return entity.toggleOn;
  }
  return ['on', 'open', 'unlocked', 'playing', 'heat', 'cool'].includes(state);
}

function isMediaEntityPlaying(entity?: HaEntityState) {
  const state = `${entity?.state ?? ''}`.trim().toLowerCase();
  const stateLabel = `${entity?.stateLabel ?? ''}`.trim().toLowerCase();
  return state === 'playing' || state === 'on' || stateLabel.includes('playing') || stateLabel.includes('riprodu');
}

function getEntityNumericValue(entity?: HaEntityState) {
  return (
    toFiniteNumber(entity?.numericValue) ??
    toFiniteNumber(entity?.currentValue) ??
    toFiniteNumber(entity?.targetValue) ??
    toFiniteNumber(entity?.state)
  );
}

function readTrimmedRecordString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : '';
}

function extractRegistryArray(payload: unknown, key: 'entities' | 'devices') {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  const record = payload as Record<string, unknown>;
  const direct = record[key];
  if (Array.isArray(direct)) {
    return direct;
  }
  const result = record.result;
  if (result && typeof result === 'object') {
    const resultDirect = (result as Record<string, unknown>)[key];
    if (Array.isArray(resultDirect)) {
      return resultDirect;
    }
  }
  return [];
}

function parseRegistryEntityEntries(payload: unknown): HaRegistryEntityEntry[] {
  return extractRegistryArray(payload, 'entities')
    .map((entry): HaRegistryEntityEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const entityId = readTrimmedRecordString(record, 'entity_id');
      if (!entityId) {
        return null;
      }
      const deviceId = readTrimmedRecordString(record, 'device_id');
      const areaId = readTrimmedRecordString(record, 'area_id');
      const name = readTrimmedRecordString(record, 'name') || readTrimmedRecordString(record, 'name_by_user');
      const originalName = readTrimmedRecordString(record, 'original_name');
      const disabledBy = readTrimmedRecordString(record, 'disabled_by');
      const hiddenBy = readTrimmedRecordString(record, 'hidden_by');
      const platform = readTrimmedRecordString(record, 'platform');
      const entityCategory = readTrimmedRecordString(record, 'entity_category');
      return {
        entityId,
        deviceId: deviceId || null,
        areaId: areaId || null,
        name: name || null,
        originalName: originalName || null,
        disabledBy: disabledBy || null,
        hiddenBy: hiddenBy || null,
        platform: platform || null,
        entityCategory: entityCategory || null,
      };
    })
    .filter((entry): entry is HaRegistryEntityEntry => entry !== null);
}

function parseRegistryDeviceEntries(payload: unknown): HaRegistryDeviceEntry[] {
  return extractRegistryArray(payload, 'devices')
    .map((entry): HaRegistryDeviceEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const id = readTrimmedRecordString(record, 'id') || readTrimmedRecordString(record, 'device_id');
      if (!id) {
        return null;
      }
      const nameByUser = readTrimmedRecordString(record, 'name_by_user');
      const manufacturer = readTrimmedRecordString(record, 'manufacturer');
      const model = readTrimmedRecordString(record, 'model');
      const registryName =
        nameByUser ||
        readTrimmedRecordString(record, 'name') ||
        readTrimmedRecordString(record, 'original_name') ||
        model ||
        id;
      const areaId = readTrimmedRecordString(record, 'area_id');
      return {
        id,
        areaId: areaId || null,
        name: registryName,
        nameByUser: nameByUser || null,
        manufacturer: manufacturer || null,
        model: model || null,
      };
    })
    .filter((entry): entry is HaRegistryDeviceEntry => entry !== null);
}

function buildDeviceAreaMap(registryDevices: HaRegistryDeviceEntry[]) {
  return registryDevices.reduce<Record<string, string>>((acc, device) => {
    if (device.areaId) {
      acc[device.id] = device.areaId;
    }
    return acc;
  }, {});
}

function buildEntityAreaMap(
  registryEntities: HaRegistryEntityEntry[],
  deviceAreaByDeviceId: Record<string, string>,
) {
  const result: Record<string, string> = {};
  registryEntities.forEach((entry) => {
    if (entry.areaId) {
      result[entry.entityId] = entry.areaId;
      return;
    }
    if (!entry.deviceId) {
      return;
    }
    const areaFromDevice = deviceAreaByDeviceId[entry.deviceId];
    if (areaFromDevice) {
      result[entry.entityId] = areaFromDevice;
    }
  });
  return result;
}

function parseHaAreaEntry(payload: unknown): HaArea | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as HaAreaCreateResult;
  const areaId = typeof record.area_id === 'string' ? record.area_id.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!areaId || !name) {
    return null;
  }
  const area: HaArea = {
    area_id: areaId,
    name,
  };
  if (Array.isArray(record.aliases)) {
    const aliases = record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (aliases.length > 0) {
      area.aliases = aliases;
    }
  }
  area.floor_id = typeof record.floor_id === 'string' && record.floor_id.trim().length > 0 ? record.floor_id : null;
  area.humidity_entity_id =
    typeof record.humidity_entity_id === 'string' && record.humidity_entity_id.trim().length > 0
      ? record.humidity_entity_id
      : null;
  area.icon = typeof record.icon === 'string' && record.icon.trim().length > 0 ? record.icon : null;
  if (typeof record.picture === 'string' && record.picture.trim().length > 0) {
    area.picture = record.picture;
  }
  area.temperature_entity_id =
    typeof record.temperature_entity_id === 'string' && record.temperature_entity_id.trim().length > 0
      ? record.temperature_entity_id
      : null;
  return area;
}

function parseHaFloorList(payload: unknown): HaFloorEntry[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload
    .map((entry): HaFloorEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const floorId = typeof record.floor_id === 'string' ? record.floor_id.trim() : '';
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      const aliases = Array.isArray(record.aliases)
        ? record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined;
      if (!floorId || !name) {
        return null;
      }
      return {
        floor_id: floorId,
        name,
        aliases,
        level: typeof record.level === 'number' ? record.level : null,
        icon: typeof record.icon === 'string' ? record.icon : null,
      } satisfies HaFloorEntry;
    })
    .filter((entry): entry is HaFloorEntry => entry !== null);
}

function parseHaFloorEntry(payload: unknown): HaFloorEntry | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const floorId = typeof record.floor_id === 'string' ? record.floor_id.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const aliases = Array.isArray(record.aliases)
    ? record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : undefined;
  if (!floorId || !name) {
    return null;
  }
  return {
    floor_id: floorId,
    name,
    aliases,
    level: typeof record.level === 'number' ? record.level : null,
    icon: typeof record.icon === 'string' ? record.icon : null,
  };
}

function buildRegistrySnapshot(entityPayload: unknown, devicePayload: unknown): RegistrySnapshot {
  const registryDevices = parseRegistryDeviceEntries(devicePayload);
  const registryEntities = parseRegistryEntityEntries(entityPayload);
  const deviceAreaByDeviceId = buildDeviceAreaMap(registryDevices);
  const entityAreaByEntityId = buildEntityAreaMap(registryEntities, deviceAreaByDeviceId);
  return { entityAreaByEntityId, registryEntities, registryDevices };
}

function RoomsTopTab({
  tab,
  isActive,
  onClick,
}: {
  tab: RoomTab;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={cn('rooms-room-chip', isActive && 'rooms-room-chip-active')}
    >
      <span className="truncate">{tab.name}</span>
      {tab.source === 'custom' ? (
        <span className="ml-2 inline-flex h-1.5 w-1.5 rounded-full bg-[color:var(--ui-accent)]" />
      ) : null}
    </button>
  );
}

export function RoomsDashboard({
  onOpenEntity,
  onToggleTile,
  onClimateStep,
  onLockTile,
  isEditMode = false,
  isLoading = false,
  haConnected,
  canManageRooms = false,
  haAreas,
  haStates,
  onCallApi,
  onCallService,
  cameraPtzEntityIds = [],
  onCameraPtzMove,
  onCameraPtzStop,
  requestedRoomId = null,
  sharedHiddenEntitiesByRoom = undefined,
  onPublishHiddenEntitiesByRoom = undefined,
  registries = undefined,
  onRefreshRegistries = undefined,
}: RoomsDashboardProps) {
  const rt = useRoomsTranslations();
  const { formatNumber, t } = useI18n();
  const roomTitleScrollerRef = React.useRef<HTMLDivElement | null>(null);
  const roomTitleDragRef = React.useRef<PointerDragState | null>(null);
  const roomTitleSuppressClickRef = React.useRef(false);
  const [customRooms, setCustomRooms] = React.useState<CustomRoomRecord[]>(readStoredCustomRooms);
  const [roomTitleScrollEdges, setRoomTitleScrollEdges] = React.useState({
    start: false,
    end: false,
  });
  // Hidden devices belong to the house, so every device of the household hides
  // the same ones. The browser copy is the offline fallback and is published
  // once when Home Assistant has none yet.
  const hiddenRoomEntitiesSetting = useSharedPresentationSetting<HiddenRoomEntitiesByRoom>({
    shared: sharedHiddenEntitiesByRoom,
    canPublish: canManageRooms,
    publish: onPublishHiddenEntitiesByRoom
      ? async (next, base) => toSharedSettingPublishResult(
        await onPublishHiddenEntitiesByRoom((current) =>
          applyHiddenEntitiesByRoomPatch(current, diffHiddenEntitiesByRoom(base, next))),
      )
      : undefined,
    readBrowser: readStoredHiddenRoomEntitiesByRoom,
    writeBrowser: writeStoredHiddenRoomEntitiesByRoom,
    isEmpty: isHiddenEntitiesByRoomEmpty,
    isEqual: isSameHiddenEntitiesByRoom,
    adoptionMarkerKey: ROOMS_HIDDEN_ENTITIES_ADOPTION_MARKER_KEY,
    onPublishFailed: () => setSectionActionError(rt('hiddenDevicesSaveFailed')),
  });
  const hiddenRoomEntitiesByRoom = hiddenRoomEntitiesSetting.value;
  const setHiddenRoomEntitiesByRoom = hiddenRoomEntitiesSetting.update;
  const [createdHaAreas, setCreatedHaAreas] = React.useState<HaArea[]>([]);
  const [deletedHaAreaIds, setDeletedHaAreaIds] = React.useState<string[]>([]);
  const [activeRoomId, setActiveRoomId] = React.useState<string>(readStoredActiveRoomId);
  const [activeCameraViewerEntityId, setActiveCameraViewerEntityId] = React.useState<string | null>(null);
  const [selectedFloorId, setSelectedFloorId] = React.useState<string>('all');
  const [isFloorLayerOpen, setIsFloorLayerOpen] = React.useState(false);
  const [isPropertyLayerOpen, setIsPropertyLayerOpen] = React.useState(false);
  const [propertyNameDrafts, setPropertyNameDrafts] = React.useState<Record<string, string>>({});
  const [isManageOpen, setIsManageOpen] = React.useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = React.useState(false);
  const [isAreaCreateDetailsOpen, setIsAreaCreateDetailsOpen] = React.useState(false);
  const [editingRoom, setEditingRoom] = React.useState<RoomEditTarget | null>(null);
  const [newRoomName, setNewRoomName] = React.useState('');
  const [areaCreationDraft, setAreaCreationDraft] = React.useState<AreaCreationDraft>(EMPTY_AREA_CREATION_DRAFT);
  const [roomCreateError, setRoomCreateError] = React.useState<string | null>(null);
  const [roomDeleteCandidate, setRoomDeleteCandidate] = React.useState<RoomDeleteCandidate | null>(null);
  const [areaActionById, setAreaActionById] = React.useState<Record<string, 'saving' | 'deleting'>>({});
  const [areaErrorById, setAreaErrorById] = React.useState<Record<string, string>>({});
  const [haFloors, setHaFloors] = React.useState<HaFloorEntry[]>([]);
  const [createdHaFloors, setCreatedHaFloors] = React.useState<HaFloorEntry[]>([]);
  const [deletedHaFloorIds, setDeletedHaFloorIds] = React.useState<string[]>([]);
  const [editingFloorId, setEditingFloorId] = React.useState<string | null>(null);
  const [floorDraftById, setFloorDraftById] = React.useState<Record<string, FloorDraft>>({});
  const [floorActionById, setFloorActionById] = React.useState<Record<string, FloorAction>>({});
  const [floorErrorById, setFloorErrorById] = React.useState<Record<string, string>>({});
  const [floorDeleteCandidate, setFloorDeleteCandidate] = React.useState<HaFloorEntry | null>(null);
  const [isAddingFloor, setIsAddingFloor] = React.useState(false);
  const [newFloorDraft, setNewFloorDraft] = React.useState<FloorDraft>(EMPTY_FLOOR_DRAFT);
  const [isCreatingFloor, setIsCreatingFloor] = React.useState(false);
  const [floorCreateError, setFloorCreateError] = React.useState<string | null>(null);
  const [isLoadingAreaMetadata, setIsLoadingAreaMetadata] = React.useState(false);
  const [hasLoadedRegistryMetadata, setHasLoadedRegistryMetadata] = React.useState(false);
  const [hasLoadedFloorMetadata, setHasLoadedFloorMetadata] = React.useState(false);
  const [entityAreaByEntityId, setEntityAreaByEntityId] = React.useState<Record<string, string>>({});
  const [registryEntityEntries, setRegistryEntityEntries] = React.useState<HaRegistryEntityEntry[]>([]);
  const [registryDeviceEntries, setRegistryDeviceEntries] = React.useState<HaRegistryDeviceEntry[]>([]);
  const [editingRoomSection, setEditingRoomSection] = React.useState<RoomSectionEditTarget | null>(null);
  const [sectionEditorPane, setSectionEditorPane] = React.useState<SectionEditorPane>('list');
  const [isSectionTargetSelectionMode, setIsSectionTargetSelectionMode] = React.useState(false);
  const [selectedSectionTargetIds, setSelectedSectionTargetIds] = React.useState<Record<string, boolean>>({});
  const [selectedSectionAddTargetIds, setSelectedSectionAddTargetIds] = React.useState<Record<string, boolean>>({});
  const [sectionDeviceSearch, setSectionDeviceSearch] = React.useState('');
  const [sectionMoveTargetAreaId, setSectionMoveTargetAreaId] = React.useState('');
  const [sectionActionBusy, setSectionActionBusy] = React.useState(false);
  const [sectionActionError, setSectionActionError] = React.useState<string | null>(null);
  // Sections showing every tile rather than the first few.
  const [expandedSectionIds, setExpandedSectionIds] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    if (canManageRooms) {
      return;
    }
    setIsManageOpen(false);
    setIsAddingFloor(false);
    setEditingFloorId(null);
    setFloorDeleteCandidate(null);
    setRoomDeleteCandidate(null);
    setEditingRoom(null);
    setEditingRoomSection(null);
    setIsSectionTargetSelectionMode(false);
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setSectionEditorPane('list');
    setSectionActionError(null);
  }, [canManageRooms]);

  const resetRoomForm = React.useCallback(() => {
    setEditingRoom(null);
    setNewRoomName('');
    setAreaCreationDraft(EMPTY_AREA_CREATION_DRAFT);
    setRoomCreateError(null);
    setIsAreaCreateDetailsOpen(false);
  }, []);

  const effectiveHaAreas = React.useMemo<HaArea[]>(() => {
    if (!haConnected) {
      return [];
    }
    const deletedAreaIds = new Set(deletedHaAreaIds);
    const localAreaById = new Map(createdHaAreas.map((area) => [area.area_id, area]));
    const visibleHaAreas = haAreas.filter((area) => !deletedAreaIds.has(area.area_id));
    const knownAreaIds = new Set(visibleHaAreas.map((area) => area.area_id));
    return [
      ...visibleHaAreas.map((area) => localAreaById.get(area.area_id) ?? area),
      ...createdHaAreas.filter((area) => !knownAreaIds.has(area.area_id) && !deletedAreaIds.has(area.area_id)),
    ];
  }, [createdHaAreas, deletedHaAreaIds, haAreas, haConnected]);

  const effectiveHaFloors = React.useMemo<HaFloorEntry[]>(() => {
    if (!haConnected) {
      return [];
    }
    const deletedFloorIds = new Set(deletedHaFloorIds);
    const localFloorById = new Map(createdHaFloors.map((floor) => [floor.floor_id, floor]));
    const visibleFloors = haFloors.filter((floor) => !deletedFloorIds.has(floor.floor_id));
    const knownFloorIds = new Set(visibleFloors.map((floor) => floor.floor_id));
    return [
      ...visibleFloors.map((floor) => localFloorById.get(floor.floor_id) ?? floor),
      ...createdHaFloors.filter(
        (floor) => !knownFloorIds.has(floor.floor_id) && !deletedFloorIds.has(floor.floor_id),
      ),
    ];
  }, [createdHaFloors, deletedHaFloorIds, haConnected, haFloors]);

  // One Home Assistant instance can manage two homes at once, and the floor
  // registry is the only place that shows it. Everything below scopes the room
  // browser to one property at a time; with a single property nothing changes.
  const {
    properties: roomProperties,
    selectedProperty,
    selectProperty,
    hasMultipleProperties,
    isGroupingCustomised,
    overrides: propertyOverrides,
    saveState: propertySaveState,
    assignFloorToProperty,
    moveFloorToNewProperty,
    renameProperty,
    resetGrouping: resetPropertyGrouping,
  } = useRoomProperties({
    floors: effectiveHaFloors,
    areas: effectiveHaAreas,
    haConnected,
    canManage: canManageRooms,
    callApi: onCallApi,
  });

  // Which entity means "an automation is holding this light off". Home
  // Assistant records that nowhere, so it is named by the user and kept in
  // Casa UI's own shared configuration document, next to the property
  // grouping — never in the entity, device or area registries.
  const lockoutKnownAreaIds = React.useMemo(
    () => effectiveHaAreas.map((area) => area.area_id),
    [effectiveHaAreas],
  );
  const lockoutKnownEntityIds = React.useMemo(() => Object.keys(haStates), [haStates]);
  const {
    config: lightLockoutConfig,
    saveState: lightLockoutSaveState,
    setLightBinding: setLightLockoutBinding,
    setRoomBinding: setRoomLockoutBinding,
  } = useLightLockouts({
    haConnected,
    canManage: canManageRooms,
    callApi: onCallApi,
    knownAreaIds: lockoutKnownAreaIds,
    knownEntityIds: lockoutKnownEntityIds,
  });

  const propertyLabel = React.useCallback(
    (property: RoomProperty | null | undefined) => property?.name?.trim() || rt('propertyUnnamed'),
    [rt],
  );

  const propertyFloorIds = React.useMemo(
    () =>
      new Set(
        hasMultipleProperties && selectedProperty
          ? selectedProperty.floorIds
          : effectiveHaFloors.map((floor) => floor.floor_id),
      ),
    [effectiveHaFloors, hasMultipleProperties, selectedProperty],
  );

  const propertyFloors = React.useMemo(
    () => effectiveHaFloors.filter((floor) => propertyFloorIds.has(floor.floor_id)),
    [effectiveHaFloors, propertyFloorIds],
  );

  const floorById = React.useMemo(
    () => new Map(effectiveHaFloors.map((floor) => [floor.floor_id, floor])),
    [effectiveHaFloors],
  );
  const areaById = React.useMemo(
    () => new Map(effectiveHaAreas.map((area) => [area.area_id, area])),
    [effectiveHaAreas],
  );
  const currentFloor = selectedFloorId === 'all' ? undefined : floorById.get(selectedFloorId);
  const currentFloorLabel = selectedFloorId === 'all' ? rt('allFloors') : currentFloor?.name ?? rt('allFloors');
  const CurrentFloorIcon = getFloorIcon(currentFloor);
  const roomCountByFloorId = React.useMemo<Record<string, number>>(() => {
    return effectiveHaAreas.reduce<Record<string, number>>((acc, area) => {
      if (area.floor_id) {
        acc[area.floor_id] = (acc[area.floor_id] ?? 0) + 1;
      }
      return acc;
    }, {});
  }, [effectiveHaAreas]);

  const haRoomTabs = React.useMemo<RoomTab[]>(
    () =>
      effectiveHaAreas.map((area) => ({
        id: area.area_id,
        name: area.name,
        source: 'ha',
      })),
    [effectiveHaAreas],
  );

  const customRoomTabs = React.useMemo<RoomTab[]>(
    () =>
      [...customRooms]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((room) => ({
          id: room.id,
          name: room.name,
          source: 'custom',
        })),
    [customRooms],
  );

  const allRoomTabs = React.useMemo<RoomTab[]>(() => {
    return [...haRoomTabs, ...customRoomTabs];
  }, [customRoomTabs, haRoomTabs]);
  const roomTabs = React.useMemo<RoomTab[]>(() => {
    if (selectedFloorId === 'all') {
      if (!hasMultipleProperties) {
        return allRoomTabs;
      }
      // "All floors" means every floor of THIS property, never both addresses.
      // Two kinds of room are deliberately kept: an area with no floor at all
      // belongs to no property and would otherwise become unreachable, and a
      // browser-local custom room was never floor-bound to begin with.
      return allRoomTabs.filter((tab) => {
        if (tab.source !== 'ha') {
          return true;
        }
        const area = effectiveHaAreas.find((haArea) => haArea.area_id === tab.id);
        if (!area?.floor_id) {
          return true;
        }
        return propertyFloorIds.has(area.floor_id);
      });
    }
    return allRoomTabs.filter((tab) => {
      if (tab.source !== 'ha') {
        return false;
      }
      const area = effectiveHaAreas.find((haArea) => haArea.area_id === tab.id);
      return area?.floor_id === selectedFloorId;
    });
  }, [allRoomTabs, effectiveHaAreas, hasMultipleProperties, propertyFloorIds, selectedFloorId]);

  const roomIds = React.useMemo(() => new Set(roomTabs.map((tab) => tab.id)), [roomTabs]);
  const activeRoomTab = React.useMemo(
    () => roomTabs.find((tab) => tab.id === activeRoomId) ?? roomTabs[0] ?? null,
    [activeRoomId, roomTabs],
  );
  const activeRoomTitle = activeRoomTab?.name ?? (selectedFloorId === 'all' ? rt('rooms') : currentFloorLabel);
  const activeRoomTitleKey = `${activeRoomTab?.id ?? 'default-room'}:${activeRoomTitle}`;
  const temperatureEntityOptions = React.useMemo(
    () =>
      Object.entries(haStates)
        .filter(([entityId, state]) => isAreaSensorEntityCandidate(entityId, state, 'temperature'))
        .map(([entityId, state]) => ({ entityId, name: getEntityFriendlyName(entityId, state) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [haStates],
  );
  const humidityEntityOptions = React.useMemo(
    () =>
      Object.entries(haStates)
        .filter(([entityId, state]) => isAreaSensorEntityCandidate(entityId, state, 'humidity'))
        .map(([entityId, state]) => ({ entityId, name: getEntityFriendlyName(entityId, state) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [haStates],
  );

  const updateRoomTitleScrollEdges = React.useCallback(() => {
    const scroller = roomTitleScrollerRef.current;
    if (!scroller) {
      return;
    }
    const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const nextEdges = {
      start: scroller.scrollLeft > 2,
      end: scroller.scrollLeft < maxScrollLeft - 2,
    };
    setRoomTitleScrollEdges((current) => {
      if (current.start === nextEdges.start && current.end === nextEdges.end) {
        return current;
      }
      return nextEdges;
    });
  }, []);

  React.useLayoutEffect(() => {
    updateRoomTitleScrollEdges();
    const scroller = roomTitleScrollerRef.current;
    if (!scroller) {
      return;
    }

    const handleResize = () => updateRoomTitleScrollEdges();
    window.addEventListener('resize', handleResize);
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(handleResize)
        : null;
    observer?.observe(scroller);
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [activeRoomTitleKey, roomTabs.length, updateRoomTitleScrollEdges]);

  const roomTitleMaskStyle = React.useMemo<React.CSSProperties>(() => {
    let maskImage = 'none';
    if (roomTitleScrollEdges.start && roomTitleScrollEdges.end) {
      maskImage =
        'linear-gradient(90deg, transparent 0, #000 1.25rem, #000 calc(100% - 1.25rem), transparent 100%)';
    } else if (roomTitleScrollEdges.start) {
      maskImage = 'linear-gradient(90deg, transparent 0, #000 1.25rem, #000 100%)';
    } else if (roomTitleScrollEdges.end) {
      maskImage = 'linear-gradient(90deg, #000 0, #000 calc(100% - 1.25rem), transparent 100%)';
    }
    return {
      maskImage,
      WebkitMaskImage: maskImage,
    };
  }, [roomTitleScrollEdges.end, roomTitleScrollEdges.start]);

  React.useEffect(() => {
    const firstRoomTab = roomTabs[0];
    if (!firstRoomTab) {
      if (activeRoomId) {
        setActiveRoomId('');
      }
      return;
    }
    if (!activeRoomId || !roomIds.has(activeRoomId)) {
      setActiveRoomId(firstRoomTab.id);
    }
  }, [activeRoomId, roomIds, roomTabs]);

  React.useEffect(() => {
    if (!requestedRoomId) return;
    setSelectedFloorId('all');
    setActiveRoomId(requestedRoomId);
  }, [requestedRoomId]);

  React.useEffect(() => {
    if (selectedFloorId === 'all') {
      return;
    }
    // A floor that was deleted, or that belongs to the property the user just
    // switched away from, cannot stay selected.
    if (floorById.has(selectedFloorId) && propertyFloorIds.has(selectedFloorId)) {
      return;
    }
    setSelectedFloorId('all');
  }, [floorById, propertyFloorIds, selectedFloorId]);

  React.useEffect(() => {
    if (isManageOpen) {
      return;
    }
    resetRoomForm();
  }, [isManageOpen, resetRoomForm]);

  React.useEffect(() => {
    if (!canManageRooms || typeof window === 'undefined') {
      return;
    }
    safeSetItem(getSafeStorage(), CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(customRooms));
  }, [canManageRooms, customRooms]);

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (!activeRoomId) {
      safeRemoveItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY);
      return;
    }
    safeSetItem(getSafeStorage(), ACTIVE_ROOM_STORAGE_KEY, activeRoomId);
  }, [activeRoomId]);

  React.useEffect(() => {
    setEditingRoomSection(null);
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setSectionEditorPane('list');
    setSectionDeviceSearch('');
    setSectionMoveTargetAreaId('');
    setSectionActionError(null);
    setExpandedSectionIds({});
  }, [activeRoomId]);

  // The entity and device registries come from the board's registry service,
  // which keeps them current through Home Assistant's registry events.
  const entityRegistryState = registries?.entity;
  const deviceRegistryState = registries?.device;
  React.useEffect(() => {
    if (!haConnected || !entityRegistryState || !deviceRegistryState) {
      setEntityAreaByEntityId({});
      setRegistryEntityEntries([]);
      setRegistryDeviceEntries([]);
      setHasLoadedRegistryMetadata(true);
      return;
    }
    if (!entityRegistryState.loaded || !deviceRegistryState.loaded) {
      setHasLoadedRegistryMetadata(false);
      return;
    }
    const snapshot = buildRegistrySnapshot(entityRegistryState.payload, deviceRegistryState.payload);
    setEntityAreaByEntityId(snapshot.entityAreaByEntityId);
    setRegistryEntityEntries(snapshot.registryEntities);
    setRegistryDeviceEntries(snapshot.registryDevices);
    setHasLoadedRegistryMetadata(true);
  }, [deviceRegistryState, entityRegistryState, haConnected]);

  React.useEffect(() => {
    if (!isManageOpen) {
      return;
    }
    setAreaErrorById({});
  }, [isManageOpen]);

  // The floors, from the same registry service.
  const floorRegistryState = registries?.floor;
  React.useEffect(() => {
    if (!haConnected || !floorRegistryState) {
      setHaFloors([]);
      setIsLoadingAreaMetadata(false);
      setHasLoadedFloorMetadata(true);
      return;
    }
    if (!floorRegistryState.loaded) {
      setIsLoadingAreaMetadata(true);
      setHasLoadedFloorMetadata(false);
      return;
    }
    setHaFloors(parseHaFloorList(floorRegistryState.payload));
    setIsLoadingAreaMetadata(false);
    setHasLoadedFloorMetadata(true);
  }, [floorRegistryState, haConnected]);

  const canUseHaAreaForm = Boolean(canManageRooms && haConnected && onCallApi);

  // Rooms are Home Assistant areas. A room made while Home Assistant is out of
  // reach would only live in this browser, so new rooms wait for the connection.
  const addHaArea = async () => {
    if (!canUseHaAreaForm || !onCallApi) {
      return;
    }
    const normalized = normalizeRoomName(newRoomName);
    if (!normalized) {
      setRoomCreateError(rt('roomNameRequired'));
      return;
    }

    setRoomCreateError(null);
    setIsCreatingRoom(true);
    try {
      const aliases = uniqueStrings(parseDelimitedList(areaCreationDraft.aliases));
      const areaCreatePayload: Record<string, unknown> = {
        type: 'config/area_registry/create',
        name: normalized,
      };
      if (areaCreationDraft.floorId.trim()) {
        areaCreatePayload.floor_id = areaCreationDraft.floorId.trim();
      }
      if (areaCreationDraft.icon.trim()) {
        areaCreatePayload.icon = areaCreationDraft.icon.trim();
      }
      if (aliases.length > 0) {
        areaCreatePayload.aliases = aliases;
      }
      if (areaCreationDraft.picture.trim()) {
        areaCreatePayload.picture = areaCreationDraft.picture.trim();
      }
      if (areaCreationDraft.temperatureEntityId.trim()) {
        areaCreatePayload.temperature_entity_id = areaCreationDraft.temperatureEntityId.trim();
      }
      if (areaCreationDraft.humidityEntityId.trim()) {
        areaCreatePayload.humidity_entity_id = areaCreationDraft.humidityEntityId.trim();
      }
      const createdArea = parseHaAreaEntry(await onCallApi(areaCreatePayload));
      if (!createdArea) {
        setRoomCreateError(rt('areaCreateFailed'));
        return;
      }
      setCreatedHaAreas((current) => {
        const withoutDuplicate = current.filter((area) => area.area_id !== createdArea.area_id);
        return [...withoutDuplicate, createdArea];
      });
      setActiveRoomId(createdArea.area_id);
      resetRoomForm();
    } catch {
      setRoomCreateError(rt('areaCreateFailed'));
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const startEditRoom = (tab: RoomTab, haArea?: HaArea | null) => {
    if (!canManageRooms) {
      return;
    }
    if (tab.source === 'ha' && !haArea) {
      return;
    }
    setEditingRoom({ id: tab.id, source: tab.source });
    setActiveRoomId(tab.id);
    setRoomCreateError(null);
    setNewRoomName(tab.name);
    if (tab.source === 'ha' && haArea) {
      const draft = buildAreaEditDraft(haArea);
      setNewRoomName(draft.name);
      setAreaCreationDraft({
        floorId: draft.floorId,
        icon: draft.icon,
        aliases: draft.aliases,
        picture: draft.picture,
        temperatureEntityId: draft.temperatureEntityId,
        humidityEntityId: draft.humidityEntityId,
      });
      setIsAreaCreateDetailsOpen(true);
      return;
    }
    setAreaCreationDraft(EMPTY_AREA_CREATION_DRAFT);
    setIsAreaCreateDetailsOpen(false);
  };

  const saveRoomEdit = async () => {
    if (!canManageRooms || !editingRoom) {
      return;
    }
    const nextName = normalizeRoomName(newRoomName);
    if (!nextName) {
      setRoomCreateError(rt('roomNameRequired'));
      return;
    }

    setRoomCreateError(null);

    if (editingRoom.source === 'custom') {
      setCustomRooms((current) =>
        current.map((room) => (room.id === editingRoom.id ? { ...room, name: nextName } : room)),
      );
      setActiveRoomId(editingRoom.id);
      resetRoomForm();
      return;
    }

    if (!onCallApi) {
      setRoomCreateError(rt('haUnavailable'));
      return;
    }

    setAreaActionById((current) => ({ ...current, [editingRoom.id]: 'saving' }));
    setAreaErrorById((current) => {
      const next = { ...current };
      delete next[editingRoom.id];
      return next;
    });

    try {
      const updatedArea = parseHaAreaEntry(
        await onCallApi({
          type: 'config/area_registry/update',
          area_id: editingRoom.id,
          name: nextName,
          floor_id: trimToNull(areaCreationDraft.floorId),
          icon: trimToNull(areaCreationDraft.icon),
          aliases: uniqueStrings(parseDelimitedList(areaCreationDraft.aliases)),
          picture: trimToNull(areaCreationDraft.picture),
          temperature_entity_id: trimToNull(areaCreationDraft.temperatureEntityId),
          humidity_entity_id: trimToNull(areaCreationDraft.humidityEntityId),
        }),
      );
      if (!updatedArea) {
        setRoomCreateError(rt('areaSaveFailed'));
        return;
      }
      setCreatedHaAreas((current) => {
        const withoutDuplicate = current.filter((area) => area.area_id !== updatedArea.area_id);
        return [...withoutDuplicate, updatedArea];
      });
      setDeletedHaAreaIds((current) => current.filter((id) => id !== updatedArea.area_id));
      setActiveRoomId(updatedArea.area_id);
      resetRoomForm();
    } catch {
      setRoomCreateError(rt('areaSaveFailed'));
    } finally {
      setAreaActionById((current) => {
        const next = { ...current };
        delete next[editingRoom.id];
        return next;
      });
    }
  };

  const submitRoomForm = async () => {
    if (!canManageRooms) {
      return;
    }
    if (editingRoom) {
      await saveRoomEdit();
      return;
    }
    await addHaArea();
  };

  // A room made in this browser before rooms required Home Assistant.
  const removeCustomRoom = (roomId: string) => {
    if (!canManageRooms) {
      return;
    }
    setCustomRooms((current) => current.filter((room) => room.id !== roomId));
    if (editingRoom?.id === roomId) {
      resetRoomForm();
    }
    if (activeRoomId === roomId) {
      const nextRoom = roomTabs.find((tab) => tab.id !== roomId);
      setActiveRoomId(nextRoom?.id ?? '');
    }
    setRoomDeleteCandidate(null);
  };

  const removeHaArea = async (areaId: string) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }

    setAreaActionById((current) => ({ ...current, [areaId]: 'deleting' }));
    setAreaErrorById((current) => {
      const next = { ...current };
      delete next[areaId];
      return next;
    });

    try {
      const result = await onCallApi({
        type: 'config/area_registry/delete',
        area_id: areaId,
      });
      if (result === null) {
        setAreaErrorById((current) => ({
          ...current,
          [areaId]: rt('areaDeleteFailed'),
        }));
        return;
      }
      setDeletedHaAreaIds((current) => uniqueStrings([...current, areaId]));
      setCreatedHaAreas((current) => current.filter((area) => area.area_id !== areaId));
      if (editingRoom?.id === areaId) {
        resetRoomForm();
      }
      if (activeRoomId === areaId) {
        const nextRoom = roomTabs.find((tab) => tab.id !== areaId);
        setActiveRoomId(nextRoom?.id ?? '');
      }
      setRoomDeleteCandidate(null);
    } catch {
      setAreaErrorById((current) => ({
        ...current,
        [areaId]: rt('areaDeleteFailed'),
      }));
    } finally {
      setAreaActionById((current) => {
        const next = { ...current };
        delete next[areaId];
        return next;
      });
    }
  };

  const resetFloorCreateForm = () => {
    setIsAddingFloor(false);
    setNewFloorDraft(EMPTY_FLOOR_DRAFT);
    setFloorCreateError(null);
  };

  const startEditFloor = (floor: HaFloorEntry) => {
    if (!canManageRooms) {
      return;
    }
    setEditingFloorId(floor.floor_id);
    setFloorDraftById((current) => ({ ...current, [floor.floor_id]: buildFloorDraft(floor) }));
    setFloorErrorById((current) => {
      const next = { ...current };
      delete next[floor.floor_id];
      return next;
    });
  };

  const createHaFloor = async () => {
    if (!canManageRooms || !onCallApi) {
      setFloorCreateError(rt('haUnavailable'));
      return;
    }
    const nextName = normalizeRoomName(newFloorDraft.name);
    if (!nextName) {
      setFloorCreateError(rt('floorNameRequired'));
      return;
    }
    const nextLevel = parseOptionalInteger(newFloorDraft.level);
    if (nextLevel === undefined) {
      setFloorCreateError(rt('levelMustBeInteger'));
      return;
    }

    setIsCreatingFloor(true);
    setFloorCreateError(null);
    try {
      const aliases = uniqueStrings(parseDelimitedList(newFloorDraft.aliases));
      const floorCreatePayload: Record<string, unknown> = {
        type: 'config/floor_registry/create',
        name: nextName,
      };
      if (aliases.length > 0) {
        floorCreatePayload.aliases = aliases;
      }
      if (nextLevel !== null) {
        floorCreatePayload.level = nextLevel;
      }
      const createdFloor = parseHaFloorEntry(
        await onCallApi(floorCreatePayload),
      );
      if (!createdFloor) {
        setFloorCreateError(rt('floorCreateFailed'));
        return;
      }
      setCreatedHaFloors((current) => {
        const withoutDuplicate = current.filter((floor) => floor.floor_id !== createdFloor.floor_id);
        return [...withoutDuplicate, createdFloor];
      });
      setDeletedHaFloorIds((current) => current.filter((id) => id !== createdFloor.floor_id));
      setSelectedFloorId(createdFloor.floor_id);
      resetFloorCreateForm();
      setIsFloorLayerOpen(false);
    } catch {
      setFloorCreateError(rt('floorCreateFailed'));
    } finally {
      setIsCreatingFloor(false);
    }
  };

  const saveHaFloor = async (floorId: string) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }
    const draft = floorDraftById[floorId];
    if (!draft) {
      return;
    }
    const nextName = normalizeRoomName(draft.name);
    if (!nextName) {
      setFloorErrorById((current) => ({ ...current, [floorId]: rt('floorNameRequired') }));
      return;
    }
    const nextLevel = parseOptionalInteger(draft.level);
    if (nextLevel === undefined) {
      setFloorErrorById((current) => ({ ...current, [floorId]: rt('levelMustBeInteger') }));
      return;
    }

    setFloorActionById((current) => ({ ...current, [floorId]: 'saving' }));
    setFloorErrorById((current) => {
      const next = { ...current };
      delete next[floorId];
      return next;
    });

    try {
      const aliases = uniqueStrings(parseDelimitedList(draft.aliases));
      const updatedFloor = parseHaFloorEntry(
        await onCallApi({
          type: 'config/floor_registry/update',
          floor_id: floorId,
          name: nextName,
          aliases,
          level: nextLevel,
        }),
      );
      if (!updatedFloor) {
        setFloorErrorById((current) => ({
          ...current,
          [floorId]: rt('floorSaveFailed'),
        }));
        return;
      }
      setCreatedHaFloors((current) => {
        const withoutDuplicate = current.filter((floor) => floor.floor_id !== updatedFloor.floor_id);
        return [...withoutDuplicate, updatedFloor];
      });
      setEditingFloorId(null);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floorId]: rt('floorSaveFailed'),
      }));
    } finally {
      setFloorActionById((current) => {
        const next = { ...current };
        delete next[floorId];
        return next;
      });
    }
  };

  const reorderHaFloor = async (floorId: string, direction: -1 | 1) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }
    // The list shows one property, so "up" and "down" mean the previous and
    // next floor of that property. Home Assistant stores one flat order, so
    // the move is applied there as a swap of the two floors' positions, which
    // leaves the other property's floors exactly where they were.
    const propertyIndex = propertyFloors.findIndex((floor) => floor.floor_id === floorId);
    const neighbourFloor = propertyIndex < 0 ? undefined : propertyFloors[propertyIndex + direction];
    if (!neighbourFloor) {
      return;
    }
    const currentIndex = effectiveHaFloors.findIndex((floor) => floor.floor_id === floorId);
    const neighbourIndex = effectiveHaFloors.findIndex(
      (floor) => floor.floor_id === neighbourFloor.floor_id,
    );
    const currentHaFloor = effectiveHaFloors[currentIndex];
    const neighbourHaFloor = effectiveHaFloors[neighbourIndex];
    if (!currentHaFloor || !neighbourHaFloor) {
      return;
    }
    const nextFloors = [...effectiveHaFloors];
    nextFloors[currentIndex] = neighbourHaFloor;
    nextFloors[neighbourIndex] = currentHaFloor;

    setFloorActionById((current) => ({ ...current, [floorId]: 'reordering' }));
    setFloorErrorById((current) => {
      const next = { ...current };
      delete next[floorId];
      return next;
    });

    try {
      await onCallApi({
        type: 'config/floor_registry/reorder',
        floor_ids: nextFloors.map((floor) => floor.floor_id),
      });
      setHaFloors(nextFloors);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floorId]: rt('floorReorderFailed'),
      }));
    } finally {
      setFloorActionById((current) => {
        const next = { ...current };
        delete next[floorId];
        return next;
      });
    }
  };

  const removeHaFloor = async (floor: HaFloorEntry) => {
    if (!canManageRooms || !onCallApi) {
      return;
    }

    setFloorActionById((current) => ({ ...current, [floor.floor_id]: 'deleting' }));
    setFloorErrorById((current) => {
      const next = { ...current };
      delete next[floor.floor_id];
      return next;
    });

    try {
      await onCallApi({
        type: 'config/floor_registry/delete',
        floor_id: floor.floor_id,
      });
      setDeletedHaFloorIds((current) => uniqueStrings([...current, floor.floor_id]));
      setCreatedHaFloors((current) => current.filter((entry) => entry.floor_id !== floor.floor_id));
      setFloorDraftById((current) => {
        const next = { ...current };
        delete next[floor.floor_id];
        return next;
      });
      if (selectedFloorId === floor.floor_id) {
        setSelectedFloorId('all');
      }
      if (editingFloorId === floor.floor_id) {
        setEditingFloorId(null);
      }
      setFloorDeleteCandidate(null);
    } catch {
      setFloorErrorById((current) => ({
        ...current,
        [floor.floor_id]: rt('floorDeleteFailed'),
      }));
    } finally {
      setFloorActionById((current) => {
        const next = { ...current };
        delete next[floor.floor_id];
        return next;
      });
    }
  };

  // The companion app's sensors describe the phone, not the room it was put in.
  const phoneAppSensorIds = React.useMemo(
    () =>
      new Set(
        registryEntityEntries
          .filter((entry) => isPhoneAppSensor(entry.entityId, entry.platform))
          .map((entry) => entry.entityId),
      ),
    [registryEntityEntries],
  );
  const registryDeviceIdByEntityId = React.useMemo(
    () => new Map(registryEntityEntries.map((entry) => [entry.entityId, entry.deviceId])),
    [registryEntityEntries],
  );
  const bucketsByAreaId = React.useMemo<Record<string, RoomEntityBuckets>>(() => {
    const byArea: Record<string, RoomEntityBuckets> = {};
    Object.keys(haStates).forEach((entityId) => {
      const areaId = entityAreaByEntityId[entityId];
      if (!areaId || phoneAppSensorIds.has(entityId)) {
        return;
      }
      const buckets = byArea[areaId] ?? createEmptyBuckets();
      bucketEntityId(entityId, buckets);
      byArea[areaId] = buckets;
    });
    return byArea;
  }, [entityAreaByEntityId, haStates, phoneAppSensorIds]);

  const activeBuckets = React.useMemo(() => {
    if (!activeRoomTab || activeRoomTab.source !== 'ha') {
      return createEmptyBuckets();
    }
    return bucketsByAreaId[activeRoomTab.id] ?? createEmptyBuckets();
  }, [activeRoomTab, bucketsByAreaId]);
  const hiddenActiveRoomEntityIds = React.useMemo(
    () => new Set(activeRoomTab ? hiddenRoomEntitiesByRoom[activeRoomTab.id] ?? [] : []),
    [activeRoomTab, hiddenRoomEntitiesByRoom],
  );
  /**
   * Entities Home Assistant reports as unavailable, or as unknown in a domain
   * where unknown means broken rather than "never used". They leave the room
   * view entirely and come back by themselves when the device does. Each
   * section says how many it is holding back, and the section editor, which
   * reads the unfiltered buckets, still lists them.
   */
  const unavailableActiveRoomEntityIds = React.useMemo(() => {
    const ids = new Set<string>();
    Object.values(activeBuckets).forEach((bucket: string[]) => {
      bucket.forEach((entityId) => {
        if (isEntityUnavailable(entityId, haStates[entityId]?.state)) ids.add(entityId);
      });
    });
    return ids;
  }, [activeBuckets, haStates]);
  const visibleActiveBuckets = React.useMemo(() => {
    const visible = filterRoomEntityBuckets(
      activeBuckets,
      (entityId) => !hiddenActiveRoomEntityIds.has(entityId) && !unavailableActiveRoomEntityIds.has(entityId),
    );
    // A camera registers one entity per stream. The room shows each camera once.
    return {
      ...visible,
      cameras: pickOneEntityPerDevice(visible.cameras, (entityId) => registryDeviceIdByEntityId.get(entityId)),
    };
  }, [activeBuckets, hiddenActiveRoomEntityIds, registryDeviceIdByEntityId, unavailableActiveRoomEntityIds]);
  const activeRoomArea = React.useMemo(
    () => (activeRoomTab?.source === 'ha' ? areaById.get(activeRoomTab.id) ?? null : null),
    [activeRoomTab, areaById],
  );
  const activeRoomAreaId = activeRoomTab?.source === 'ha' ? activeRoomTab.id : null;

  // The binding in effect for each light in this room, without the clock in the
  // dependency list: the remaining time is read at render, so a running timer
  // does not re-run this memo once a second.
  const lockoutByLightEntityId = React.useMemo(() => {
    const result: Record<string, { binding: LockoutBinding; scope: 'light' | 'room'; isHeld: boolean }> = {};
    visibleActiveBuckets.lights.forEach((entityId) => {
      const resolved = resolveLightLockoutBinding(lightLockoutConfig, entityId, activeRoomAreaId);
      if (!resolved) return;
      result[entityId] = {
        binding: resolved.binding,
        scope: resolved.scope,
        isHeld: isLockoutHoldActive(haStates[resolved.binding.holdEntityId]),
      };
    });
    return result;
  }, [activeRoomAreaId, haStates, lightLockoutConfig, visibleActiveBuckets.lights]);

  // A second hand is only worth running while a hold actually has a timer
  // reporting a remaining time; otherwise the badge is static text.
  const hasRunningLockoutTimer = React.useMemo(
    () =>
      Object.values(lockoutByLightEntityId).some(
        (entry) =>
          entry.isHeld &&
          Boolean(entry.binding.timerEntityId) &&
          resolveLockoutRemainingMs(haStates[entry.binding.timerEntityId ?? '']) !== null,
      ),
    [haStates, lockoutByLightEntityId],
  );
  const [lockoutClockMs, setLockoutClockMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!hasRunningLockoutTimer) {
      return undefined;
    }
    const intervalId = window.setInterval(() => setLockoutClockMs(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [hasRunningLockoutTimer]);

  // Only domains whose state can express "held" are offered, so the picker
  // stays a list a person can read rather than every entity in the house.
  const lockoutHoldCandidateIds = React.useMemo(
    () =>
      Object.keys(haStates).filter((entityId) =>
        (LOCKOUT_HOLD_DOMAINS as readonly string[]).includes(entityId.split('.')[0]!),
      ),
    [haStates],
  );
  const lockoutTimerCandidateIds = React.useMemo(
    () =>
      Object.keys(haStates).filter((entityId) =>
        (LOCKOUT_TIMER_DOMAINS as readonly string[]).includes(entityId.split('.')[0]!),
      ),
    [haStates],
  );

  /**
   * What a light an automation is deliberately holding off adds to its tile's
   * status, or null.
   *
   * Without it the tile shows an ordinary "off" and switching it on appears to
   * do nothing, because the automation turns the light straight back off. The
   * remaining time is shown only when a timer entity actually reported one.
   */
  const resolveLightLockoutLabel = React.useCallback(
    (entityId: string) => {
      const entry = lockoutByLightEntityId[entityId];
      if (!entry || !entry.isHeld) {
        return null;
      }
      const remainingMs = entry.binding.timerEntityId
        ? resolveLockoutRemainingMs(haStates[entry.binding.timerEntityId], lockoutClockMs)
        : null;
      return remainingMs === null
        ? rt('lockoutHeld')
        : rt('lockoutRemaining', { time: formatLockoutRemaining(remainingMs) });
    },
    [haStates, lockoutByLightEntityId, lockoutClockMs, rt],
  );
  const registryEntityByEntityId = React.useMemo(
    () => new Map(registryEntityEntries.map((entry) => [entry.entityId, entry])),
    [registryEntityEntries],
  );
  const registryDeviceById = React.useMemo(
    () => new Map(registryDeviceEntries.map((entry) => [entry.id, entry])),
    [registryDeviceEntries],
  );
  const roomRegistryByEntityId = React.useMemo(
    () =>
      new Map<string, RoomRegistryEntity>(
        registryEntityEntries.map((entry) => [
          entry.entityId,
          {
            entityId: entry.entityId,
            deviceId: entry.deviceId,
            entityCategory: entry.entityCategory,
            hiddenBy: entry.hiddenBy,
          },
        ]),
      ),
    [registryEntityEntries],
  );
  // The room's appliances, drawn with their controls in place where the board
  // provides them (see RoomDevicePanels), and the sensors that say how the
  // room is. A page drawn on its own keeps every device as a tile.
  const deviceDetailEnvironment = useDeviceDetailEnvironment();
  const hasDeviceDetailEnvironment = deviceDetailEnvironment !== null;
  const roomPanelEntityIds = React.useMemo(
    () =>
      hasDeviceDetailEnvironment
        ? uniqueStrings([
            ...visibleActiveBuckets.climates,
            ...visibleActiveBuckets.fans,
            ...visibleActiveBuckets.covers,
            ...visibleActiveBuckets.others,
          ]).filter(
            (entityId) => roomPanelKind(entityId) !== undefined && !roomRegistryByEntityId.get(entityId)?.entityCategory,
          )
        : [],
    [hasDeviceDetailEnvironment, roomRegistryByEntityId, visibleActiveBuckets],
  );
  // Devices known by their buttons (a litter box, a feeder) are one panel of
  // actions instead of a tile per button.
  const roomActionAppliances = React.useMemo(
    () =>
      hasDeviceDetailEnvironment
        ? selectRoomActionAppliances(
            uniqueStrings(Object.values(visibleActiveBuckets).flat()),
            roomRegistryByEntityId,
            (entityId) =>
              MAINTENANCE_BUTTON_CLASSES.has(`${haStates[entityId]?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase()),
          )
        : [],
    [haStates, hasDeviceDetailEnvironment, roomRegistryByEntityId, visibleActiveBuckets],
  );
  const roomPanelEntityIdSet = React.useMemo(
    () => new Set([...roomPanelEntityIds, ...roomActionAppliances.flatMap((appliance) => appliance.buttonIds)]),
    [roomActionAppliances, roomPanelEntityIds],
  );
  const roomPanelDeviceCount = roomPanelEntityIds.length + roomActionAppliances.length;
  const roomAmbientSensors = React.useMemo<RoomAmbientSensors>(() => {
    if (!hasDeviceDetailEnvironment) return {};
    const applianceDeviceIds = new Set(
      roomPanelEntityIds.map((entityId) => roomRegistryByEntityId.get(entityId)?.deviceId).filter(Boolean),
    );
    const pick = (kind: 'temperature' | 'humidity', configured: string | null | undefined) => {
      // The sensor Home Assistant's area names, when it has one.
      if (configured && haStates[configured]) return configured;
      const candidates = visibleActiveBuckets.sensors.filter(
        (entityId) =>
          entityId.startsWith('sensor.') &&
          `${haStates[entityId]?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase() === kind &&
          !roomRegistryByEntityId.get(entityId)?.entityCategory,
      );
      // A room sensor before an appliance's own probe (a humidifier measures
      // the air at its outlet, not the room's).
      return (
        candidates.find((entityId) => !applianceDeviceIds.has(roomRegistryByEntityId.get(entityId)?.deviceId)) ??
        candidates[0]
      );
    };
    return {
      temperature: pick('temperature', activeRoomArea?.temperature_entity_id),
      humidity: pick('humidity', activeRoomArea?.humidity_entity_id),
    };
  }, [activeRoomArea, haStates, hasDeviceDetailEnvironment, roomPanelEntityIds, roomRegistryByEntityId, visibleActiveBuckets]);
  const hasRoomPanels =
    roomPanelDeviceCount > 0 || Boolean(roomAmbientSensors.temperature || roomAmbientSensors.humidity);
  // Panels that fill one column only (one appliance, or just the readings)
  // take the first column of the page instead of a row across it, where a
  // lone panel would be stretched thin.
  const roomPanelsInColumn =
    hasRoomPanels &&
    roomPanelColumns(
      Number(Boolean(roomAmbientSensors.temperature)) + Number(Boolean(roomAmbientSensors.humidity)),
      roomPanelDeviceCount,
    ) === 1;

  const canOpenActiveHaRoomSection = Boolean(
    canManageRooms && activeRoomTab?.source === 'ha' && haConnected && onCallApi,
  );
  const canEditActiveHaRoom = Boolean(canOpenActiveHaRoomSection && canManageRooms);

  const mediaEntityIds = React.useMemo(
    () => {
      const ids = visibleActiveBuckets.medias;
      return [...ids].sort((left, right) => {
        const leftPlaying = isMediaEntityPlaying(haStates[left]);
        const rightPlaying = isMediaEntityPlaying(haStates[right]);
        if (leftPlaying === rightPlaying) {
          return 0;
        }
        return leftPlaying ? -1 : 1;
      });
    },
    [haStates, visibleActiveBuckets.medias],
  );
  const isAnyMediaActive = React.useMemo(
    () => mediaEntityIds.some((entityId) => isMediaEntityPlaying(haStates[entityId])),
    [haStates, mediaEntityIds],
  );

  const formatTemperature = React.useCallback(
    (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`,
    [formatNumber],
  );

  const roomAmbientSubtitle = React.useMemo(() => {
    // The sensors the panels below draw (found in the room when Home
    // Assistant's area names none), else the ones the area names.
    const temperatureEntityId = roomAmbientSensors.temperature ?? activeRoomArea?.temperature_entity_id ?? null;
    const humidityEntityId = roomAmbientSensors.humidity ?? activeRoomArea?.humidity_entity_id ?? null;
    // No thermometer in the room: what its air conditioner or thermostat measures.
    const climateTemperature = roomPanelEntityIds
      .filter((entityId) => entityId.startsWith('climate.'))
      .map((entityId) => Number(haStates[entityId]?.rawAttributes?.current_temperature))
      .find((value) => Number.isFinite(value));
    const temperatureValue =
      (temperatureEntityId ? getEntityNumericValue(haStates[temperatureEntityId]) : undefined) ?? climateTemperature;
    const humidityValue = humidityEntityId ? getEntityNumericValue(haStates[humidityEntityId]) : undefined;
    const temperatureLabel = typeof temperatureValue === 'number' ? formatTemperature(temperatureValue) : null;
    const humidityLabel = typeof humidityValue === 'number' ? `${formatNumber(humidityValue, { maximumFractionDigits: 0 })}%` : null;

    if (temperatureLabel && humidityLabel) {
      return rt('ambientBoth', { temperature: temperatureLabel, humidity: humidityLabel });
    }
    if (temperatureLabel) {
      return rt('ambientTemperature', { temperature: temperatureLabel });
    }
    if (humidityLabel) {
      return rt('ambientHumidity', { humidity: humidityLabel });
    }
    return rt('noSensor');
  }, [activeRoomArea, formatNumber, formatTemperature, haStates, roomAmbientSensors, roomPanelEntityIds, rt]);

  const roomsGridBreakpoint = useGridEngineBreakpoint();
  const isSecurityAlert = React.useMemo(
    () =>
      visibleActiveBuckets.locks.some((entityId) => isEntityOn(entityId, haStates[entityId])) ||
      visibleActiveBuckets.covers.some((entityId) => isEntityOn(entityId, haStates[entityId])) ||
      visibleActiveBuckets.sensors.some((entityId) => isSecurityAlertEntity(entityId, haStates[entityId])),
    [haStates, visibleActiveBuckets.covers, visibleActiveBuckets.locks, visibleActiveBuckets.sensors],
  );
  const isMobileRoomsGrid =
    roomsGridBreakpoint === 'xs' || roomsGridBreakpoint === 'sm' || roomsGridBreakpoint === 'md';

  // What the header says about the room at a glance. Facts, not controls: the
  // tiles below are what switches things.
  const roomStatusChips = React.useMemo(() => {
    const chips: Array<{ id: string; icon: LucideIcon; value: string; label: string }> = [];
    const activeClimateId = visibleActiveBuckets.climates.find((entityId) => {
      const state = `${haStates[entityId]?.state ?? ''}`.trim().toLowerCase();
      return state !== '' && state !== 'off';
    });
    if (activeClimateId) {
      const entity = haStates[activeClimateId];
      const current = toFiniteNumber(entity?.currentValue) ?? toFiniteNumber(entity?.rawAttributes?.current_temperature);
      chips.push({
        id: 'climate',
        icon: Thermometer,
        value: current !== undefined ? formatTemperature(current) : rt('stateOnMasculine'),
        label: rt('climate'),
      });
    }
    if (isAnyMediaActive) {
      chips.push({ id: 'media', icon: Music2, value: rt('statePlaying'), label: rt('domainMedia') });
    }
    const activeLightCount = visibleActiveBuckets.lights.filter((entityId) => isEntityOn(entityId, haStates[entityId])).length;
    if (activeLightCount > 0) {
      chips.push({
        id: 'lights',
        icon: Lightbulb,
        value: activeLightCount === 1 ? rt('lightsOnOne') : rt('lightsOnMany', { count: activeLightCount }),
        label: rt('lights'),
      });
    }
    return chips;
  }, [formatTemperature, haStates, isAnyMediaActive, rt, visibleActiveBuckets.climates, visibleActiveBuckets.lights]);

  const buildSectionDeviceTargets = React.useCallback(
    (entityIds: string[]): RoomSectionDeviceTarget[] => {
      type TargetDraft = {
        id: string;
        kind: 'device' | 'entity';
        deviceId?: string;
        entityIds: string[];
        domains: Set<string>;
      };

      const drafts = new Map<string, TargetDraft>();
      uniqueStrings(entityIds).forEach((entityId) => {
        const registryEntity = registryEntityByEntityId.get(entityId);
        const deviceId = registryEntity?.deviceId ?? null;
        const key = deviceId ? `device:${deviceId}` : `entity:${entityId}`;
        const draft =
          drafts.get(key) ??
          {
            id: key,
            kind: deviceId ? 'device' : 'entity',
            deviceId: deviceId ?? undefined,
            entityIds: [],
            domains: new Set<string>(),
          };
        draft.entityIds.push(entityId);
        draft.domains.add(entityId.split('.')[0]!);
        drafts.set(key, draft);
      });

      return Array.from(drafts.values())
        .map((draft) => {
          // A draft only exists once an entity id was pushed to it, so [0] is there.
          const firstEntityId =
            draft.entityIds.find((entityId) => !hiddenActiveRoomEntityIds.has(entityId)) ?? draft.entityIds[0]!;
          const firstEntity = haStates[firstEntityId];
          const registryEntity = registryEntityByEntityId.get(firstEntityId);
          const registryDevice = draft.deviceId ? registryDeviceById.get(draft.deviceId) : undefined;
          const domains = Array.from(draft.domains).sort();
          const entities = draft.entityIds
            .map((entityId) => {
              const domain = entityId.split('.')[0]!;
              const state = haStates[entityId];
              return {
                entityId,
                name: getEntityFriendlyName(entityId, state),
                domain,
                status: formatEntityStateLabel(entityId, state, rt),
                isVisible: !hiddenActiveRoomEntityIds.has(entityId),
              } satisfies RoomSectionDeviceEntityTarget;
            })
            .sort((left, right) => left.name.localeCompare(right.name));
          const entityLabel = getEntityFriendlyName(firstEntityId, firstEntity);
          const deviceLabel = registryDevice?.name?.trim();
          const name = draft.entityIds.length > 1 && draft.kind === 'device' && deviceLabel ? deviceLabel : entityLabel;
          const deviceName =
            draft.kind === 'device' && deviceLabel
              ? deviceLabel
              : registryEntity?.originalName?.trim() || registryEntity?.name?.trim() || firstEntityId;
          const domainLabel = domains.map((domain) => formatDomainLabel(domain, rt)).join(' / ');
          const subtitle =
            draft.entityIds.length > 1
              ? rt('entityCount', { count: draft.entityIds.length, domain: domainLabel })
              : domainLabel;
          const areaId =
            registryEntity?.areaId ??
            (draft.deviceId ? registryDeviceById.get(draft.deviceId)?.areaId ?? null : null) ??
            entityAreaByEntityId[firstEntityId] ??
            null;
          return {
            id: draft.id,
            kind: draft.kind,
            deviceId: draft.deviceId,
            entityIds: draft.entityIds,
            entities,
            name,
            deviceName,
            subtitle,
            areaId,
            domains,
          } satisfies RoomSectionDeviceTarget;
        })
        .sort((left, right) => left.name.localeCompare(right.name));
    },
    [entityAreaByEntityId, haStates, hiddenActiveRoomEntityIds, registryDeviceById, registryEntityByEntityId, rt],
  );

  // ── Tiles ────────────────────────────────────────────────────────────────

  const tileConnection: TileConnection = haConnected ? 'connected' : isLoading ? 'loading' : 'offline';
  const formatTileNumber = React.useCallback(
    (value: number, options?: Intl.NumberFormatOptions) => formatNumber(value, options),
    [formatNumber],
  );

  const buildRoomTiles = React.useCallback(
    (entityIds: readonly string[]): HomeTile[] => {
      // Several entities of one device share a long name; the tiles keep the
      // part that tells them apart rather than the same truncated beginning.
      const labelByEntityId = new Map(
        disambiguateEntityLabels(
          entityIds.map((entityId) => ({ entityId, name: getEntityFriendlyName(entityId, haStates[entityId]) })),
        ).map((entry) => [entry.entityId, entry.label]),
      );
      return entityIds.flatMap((entityId) => {
        const kind = resolveRoomTileKind(entityId);
        if (!kind) return [];
        const widget = buildRoomTileWidget(entityId, kind, labelByEntityId.get(entityId) ?? entityId);
        const presentation = describeTile(widget, haStates[entityId], t, formatTileNumber, tileConnection);
        const lockout = kind === 'light' ? resolveLightLockoutLabel(entityId) : null;
        return [
          {
            widget,
            presentation: lockout ? { ...presentation, status: `${presentation.status} · ${lockout}` } : presentation,
            wide: isRoomTileWide(kind) && !presentation.unavailable,
          },
        ];
      });
    },
    [formatTileNumber, haStates, resolveLightLockoutLabel, t, tileConnection],
  );

  const roomEntityIds = React.useMemo(() => Object.values(activeBuckets).flat(), [activeBuckets]);

  const roomSections = React.useMemo(() => {
    const isShown = (entityId: string) =>
      !hiddenActiveRoomEntityIds.has(entityId) && !unavailableActiveRoomEntityIds.has(entityId);
    const otherEntityIds = selectRoomOtherEntityIds(
      getRoomSectionEntityIds('accessories', activeBuckets),
      roomEntityIds,
      roomRegistryByEntityId,
    );
    const definitions: Array<Omit<RoomSectionView, 'tiles' | 'unavailableCount' | 'hiddenCount'> & { shown: string[] }> = [
      {
        id: 'clima',
        label: rt('climate'),
        // The ones drawn as panels above are not repeated as tiles.
        shown: [...visibleActiveBuckets.climates, ...visibleActiveBuckets.fans].filter(
          (entityId) => !roomPanelEntityIdSet.has(entityId),
        ),
        editEntityIds: getRoomSectionEntityIds('clima', activeBuckets),
        emptyTitle: rt('noClimate'),
        emptyDescription: rt('climateEmptyDescription'),
      },
      {
        id: 'lights',
        label: rt('lights'),
        shown: visibleActiveBuckets.lights,
        editEntityIds: getRoomSectionEntityIds('lights', activeBuckets),
        emptyTitle: rt('noLights'),
        emptyDescription: rt('lightsEmptyDescription'),
      },
      {
        id: 'switches',
        label: rt('switches'),
        shown: visibleActiveBuckets.switches,
        editEntityIds: getRoomSectionEntityIds('switches', activeBuckets),
        emptyTitle: rt('noSwitches'),
        emptyDescription: rt('switchesEmptyDescription'),
      },
      {
        id: 'security',
        label: rt('security'),
        shown: [...visibleActiveBuckets.locks, ...visibleActiveBuckets.cameras],
        editEntityIds: getRoomSectionEntityIds('security', activeBuckets),
        emptyTitle: rt('noSecurity'),
        emptyDescription: rt('securityEmptyDescription'),
      },
      {
        id: 'media',
        label: rt('domainMedia'),
        shown: mediaEntityIds,
        editEntityIds: getRoomSectionEntityIds('media', activeBuckets),
        emptyTitle: rt('noMedia'),
        emptyDescription: rt('mediaEmptyDescription'),
      },
      {
        id: 'accessories',
        label: rt('otherDevices'),
        shown: otherEntityIds.filter(isShown).filter((entityId) => !roomPanelEntityIdSet.has(entityId)),
        editEntityIds: otherEntityIds,
        emptyTitle: rt('noOtherDevices'),
        emptyDescription: rt('otherDevicesDescription'),
      },
    ];
    return new Map<string, RoomSectionView>(
      definitions.map(({ shown, ...definition }) => [
        definition.id,
        {
          ...definition,
          editEntityIds: uniqueStrings(definition.editEntityIds),
          tiles: buildRoomTiles(shown),
          unavailableCount: definition.editEntityIds.filter(
            (entityId) => unavailableActiveRoomEntityIds.has(entityId) && !hiddenActiveRoomEntityIds.has(entityId),
          ).length,
          hiddenCount: definition.editEntityIds.filter(
            (entityId) => hiddenActiveRoomEntityIds.has(entityId) && !unavailableActiveRoomEntityIds.has(entityId),
          ).length,
        },
      ]),
    );
  }, [
    activeBuckets,
    buildRoomTiles,
    hiddenActiveRoomEntityIds,
    mediaEntityIds,
    roomEntityIds,
    roomPanelEntityIdSet,
    roomRegistryByEntityId,
    rt,
    unavailableActiveRoomEntityIds,
    visibleActiveBuckets,
  ]);

  const openRoomTile = (widget: Widget) => {
    // A camera's detail is the room's camera viewer; everything else opens the
    // app's device detail, which is where a lock asks for its code.
    if (widget.kind === 'camera') {
      setActiveCameraViewerEntityId(widget.entityId);
      return;
    }
    onOpenEntity?.(widget.entityId);
  };

  const tileActions: TileActions = {
    // Without a command path from the host the icons stay what they show.
    connection: onToggleTile ? tileConnection : 'offline',
    onToggleTile: (widget) => onToggleTile?.(widget),
    onOpenTile: openRoomTile,
    onClimateStep: (widget, nextSetpoint) => onClimateStep?.(widget, nextSetpoint),
  };

  const lockFromTile = (widget: Widget) => {
    if (onLockTile) {
      onLockTile(widget);
      return;
    }
    void onCallService?.('lock', 'lock', { entity_id: widget.entityId });
  };

  // Locking is harmless, so an unlocked lock locks from its icon in one tap.
  // Unlocking, and any lock that wants a code, goes through its detail.
  const canLockFromTile = (tile: HomeTile) => {
    const entity = haStates[tile.widget.entityId];
    const state = `${entity?.state ?? ''}`.trim().toLowerCase();
    return (
      tileConnection === 'connected' &&
      Boolean(onLockTile || onCallService) &&
      !tile.presentation.unavailable &&
      !tile.presentation.command &&
      (state === 'unlocked' || state === 'open') &&
      !entity?.rawAttributes?.code_format
    );
  };

  const renderRoomTile = (tile: HomeTile) => {
    const { widget, presentation } = tile;
    if (widget.kind === 'lock' && canLockFromTile(tile)) {
      return (
        <Tile
          key={widget.id}
          name={presentation.name}
          status={presentation.status}
          icon={presentation.icon}
          tone={presentation.tone}
          onToggle={() => lockFromTile(widget)}
          toggleLabel={rt('lockNamed', { name: presentation.name })}
          onOpen={() => openRoomTile(widget)}
          openLabel={t('compact.home.openDetail', { name: presentation.name, status: presentation.status })}
        />
      );
    }
    return <TileFor key={widget.id} tile={tile} props={tileActions} />;
  };

  // ── Section editor ───────────────────────────────────────────────────────

  const startEditRoomSection = React.useCallback(
    (target: RoomSectionEditTarget, pane: SectionEditorPane = 'list') => {
      if (!canOpenActiveHaRoomSection) {
        return;
      }
      setEditingRoomSection({
        ...target,
        entityIds: uniqueStrings(target.entityIds),
      });
      setSelectedSectionTargetIds({});
      setSelectedSectionAddTargetIds({});
      setIsSectionTargetSelectionMode(false);
      setSectionEditorPane(pane);
      setSectionDeviceSearch('');
      setSectionMoveTargetAreaId('');
      setSectionActionError(null);
    },
    [canOpenActiveHaRoomSection],
  );

  const closeSectionEditor = () => {
    if (sectionActionBusy) {
      return;
    }
    setSelectedSectionTargetIds({});
    setSelectedSectionAddTargetIds({});
    setIsSectionTargetSelectionMode(false);
    setSectionEditorPane('list');
    setEditingRoomSection(null);
  };

  const sectionEditTargets = React.useMemo(
    () => (editingRoomSection ? buildSectionDeviceTargets(editingRoomSection.entityIds) : []),
    [buildSectionDeviceTargets, editingRoomSection],
  );
  const selectedSectionTargets = React.useMemo(
    () => sectionEditTargets.filter((target) => selectedSectionTargetIds[target.id]),
    [sectionEditTargets, selectedSectionTargetIds],
  );
  const sectionAddCandidates = React.useMemo(() => {
    if (!editingRoomSection || activeRoomTab?.source !== 'ha') {
      return [];
    }
    const candidateEntityIds = registryEntityEntries
      .filter((entry) => {
        if (!Object.prototype.hasOwnProperty.call(haStates, entry.entityId)) {
          return false;
        }
        // Configuration and diagnostic entities describe the installation.
        if (entry.entityCategory) {
          return false;
        }
        if (!doesEntityMatchRoomSection(entry.entityId, editingRoomSection.id)) {
          return false;
        }
        const effectiveAreaId = entityAreaByEntityId[entry.entityId] ?? null;
        if (effectiveAreaId !== activeRoomTab.id) {
          return true;
        }
        // Already in this room, so it is only worth offering when it is hidden
        // — otherwise it is on screen already.
        return hiddenActiveRoomEntityIds.has(entry.entityId);
      })
      .map((entry) => entry.entityId);
    return buildSectionDeviceTargets(candidateEntityIds).filter(
      (target) =>
        target.areaId !== activeRoomTab.id ||
        target.entityIds.some((entityId) => hiddenActiveRoomEntityIds.has(entityId)),
    );
  }, [
    activeRoomTab,
    buildSectionDeviceTargets,
    editingRoomSection,
    entityAreaByEntityId,
    haStates,
    hiddenActiveRoomEntityIds,
    registryEntityEntries,
  ]);
  const visibleSectionAddCandidates = React.useMemo(() => {
    const query = sectionDeviceSearch.trim().toLowerCase();
    if (!query) {
      return sectionAddCandidates;
    }
    return sectionAddCandidates.filter((target) => {
      const haystack = [
        target.name,
        target.deviceName,
        target.subtitle,
        target.entityIds.join(' '),
        target.areaId ? areaById.get(target.areaId)?.name ?? '' : rt('unassignedRoom'),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [areaById, rt, sectionAddCandidates, sectionDeviceSearch]);
  const selectedSectionAddTargets = React.useMemo(
    () => sectionAddCandidates.filter((target) => selectedSectionAddTargetIds[target.id]),
    [sectionAddCandidates, selectedSectionAddTargetIds],
  );

  const refreshRegistrySnapshot = React.useCallback(async () => {
    await onRefreshRegistries?.();
  }, [onRefreshRegistries]);

  const applyOptimisticRegistryAreaUpdate = React.useCallback(
    (targets: RoomSectionDeviceTarget[], nextAreaId: string | null) => {
      const targetDeviceIds = new Set(targets.flatMap((target) => (target.deviceId ? [target.deviceId] : [])));
      const directlyUpdatedEntityIds = new Set(targets.flatMap((target) => target.entityIds));
      const affectedEntityIds = new Set<string>();

      targets.forEach((target) => {
        if (target.kind === 'device' && target.deviceId) {
          registryEntityEntries.forEach((entry) => {
            if (entry.deviceId === target.deviceId && (!entry.areaId || target.entityIds.includes(entry.entityId))) {
              affectedEntityIds.add(entry.entityId);
            }
          });
          return;
        }
        target.entityIds.forEach((entityId) => affectedEntityIds.add(entityId));
      });

      setRegistryDeviceEntries((current) =>
        current.map((device) => (targetDeviceIds.has(device.id) ? { ...device, areaId: nextAreaId } : device)),
      );
      setRegistryEntityEntries((current) =>
        current.map((entry) =>
          directlyUpdatedEntityIds.has(entry.entityId) ? { ...entry, areaId: nextAreaId } : entry,
        ),
      );
      setEntityAreaByEntityId((current) => {
        const next = { ...current };
        affectedEntityIds.forEach((entityId) => {
          if (nextAreaId) {
            next[entityId] = nextAreaId;
            return;
          }
          delete next[entityId];
        });
        return next;
      });
    },
    [registryEntityEntries],
  );

  const assignSectionTargetsToArea = React.useCallback(
    async (targets: RoomSectionDeviceTarget[], nextAreaId: string | null) => {
      if (!canManageRooms || !onCallApi || targets.length === 0) {
        return false;
      }
      setSectionActionBusy(true);
      setSectionActionError(null);
      const normalizedAreaId = nextAreaId && nextAreaId.trim().length > 0 ? nextAreaId : null;
      try {
        for (const target of targets) {
          if (target.kind === 'device' && target.deviceId) {
            const deviceResult = await onCallApi({
              type: 'config/device_registry/update',
              device_id: target.deviceId,
              area_id: normalizedAreaId,
            });
            if (deviceResult === null) {
              throw new Error('device update failed');
            }

            const directEntityIds = target.entityIds.filter((entityId) => registryEntityByEntityId.get(entityId)?.areaId);
            for (const entityId of directEntityIds) {
              const entityResult = await onCallApi({
                type: 'config/entity_registry/update',
                entity_id: entityId,
                area_id: normalizedAreaId,
              });
              if (entityResult === null) {
                throw new Error('entity update failed');
              }
            }
            continue;
          }

          for (const entityId of target.entityIds) {
            const entityResult = await onCallApi({
              type: 'config/entity_registry/update',
              entity_id: entityId,
              area_id: normalizedAreaId,
            });
            if (entityResult === null) {
              throw new Error('entity update failed');
            }
          }
        }

        applyOptimisticRegistryAreaUpdate(targets, normalizedAreaId);
        const movedEntityIds = new Set(targets.flatMap((target) => target.entityIds));
        if (normalizedAreaId === activeRoomTab?.id) {
          setHiddenRoomEntitiesByRoom((current) => {
            const currentHiddenIds = current[activeRoomTab.id] ?? [];
            const nextHiddenIds = currentHiddenIds.filter((entityId) => !movedEntityIds.has(entityId));
            if (nextHiddenIds.length === currentHiddenIds.length) {
              return current;
            }
            const next = { ...current };
            if (nextHiddenIds.length > 0) {
              next[activeRoomTab.id] = nextHiddenIds;
            } else {
              delete next[activeRoomTab.id];
            }
            return next;
          });
        }
        setEditingRoomSection((current) => {
          if (!current || activeRoomTab?.source !== 'ha') {
            return current;
          }
          const nextEntityIds =
            normalizedAreaId === activeRoomTab.id
              ? uniqueStrings([...current.entityIds, ...Array.from(movedEntityIds)])
              : current.entityIds.filter((entityId) => !movedEntityIds.has(entityId));
          return { ...current, entityIds: nextEntityIds };
        });
        setSelectedSectionTargetIds({});
        setSelectedSectionAddTargetIds({});
        setIsSectionTargetSelectionMode(false);
        void refreshRegistrySnapshot().catch(() => undefined);
        return true;
      } catch {
        setSectionActionError(rt('devicesUpdateFailed'));
        return false;
      } finally {
        setSectionActionBusy(false);
      }
    },
    [
      activeRoomTab,
      applyOptimisticRegistryAreaUpdate,
      canManageRooms,
      onCallApi,
      refreshRegistrySnapshot,
      registryEntityByEntityId,
      rt,
      setHiddenRoomEntitiesByRoom,
    ],
  );

  const toggleRoomEntityVisibility = React.useCallback((entityId: string) => {
    if (!canManageRooms || !activeRoomTab || activeRoomTab.source !== 'ha') {
      return;
    }
    const roomId = activeRoomTab.id;
    setHiddenRoomEntitiesByRoom((current) => {
      const currentHiddenIds = current[roomId] ?? [];
      const isHidden = currentHiddenIds.includes(entityId);
      const nextHiddenIds = isHidden
        ? currentHiddenIds.filter((hiddenEntityId) => hiddenEntityId !== entityId)
        : uniqueStrings([...currentHiddenIds, entityId]);
      const next = { ...current };
      if (nextHiddenIds.length > 0) {
        next[roomId] = nextHiddenIds;
      } else {
        delete next[roomId];
      }
      return next;
    });
    setSectionActionError(null);
  }, [activeRoomTab, canManageRooms, setHiddenRoomEntitiesByRoom]);

  const enterSectionSelectionMode = () => {
    if (!canEditActiveHaRoom) {
      return;
    }
    setIsSectionTargetSelectionMode(true);
    setSelectedSectionTargetIds({});
    setSectionActionError(null);
  };

  const cancelSectionTargetSelection = () => {
    setIsSectionTargetSelectionMode(false);
    setSelectedSectionTargetIds({});
    setSectionActionError(null);
  };

  const toggleSectionTargetSelection = (targetId: string) => {
    if (!canManageRooms) {
      return;
    }
    setSelectedSectionTargetIds((current) => {
      const next = { ...current };
      if (next[targetId]) {
        delete next[targetId];
      } else {
        next[targetId] = true;
      }
      return next;
    });
    setSectionActionError(null);
  };

  const toggleSectionAddTargetSelection = (targetId: string) => {
    if (!canManageRooms) {
      return;
    }
    setSelectedSectionAddTargetIds((current) => {
      const next = { ...current };
      if (next[targetId]) {
        delete next[targetId];
      } else {
        next[targetId] = true;
      }
      return next;
    });
    setSectionActionError(null);
  };

  const openSectionEditor = (section: { id: string; label: string; editEntityIds: string[] }, pane: SectionEditorPane = 'list') =>
    startEditRoomSection({ id: section.id, label: section.label, entityIds: section.editEntityIds }, pane);

  // ── Room sections ────────────────────────────────────────────────────────

  const renderSectionEditButton = (section: { id: string; label: string; editEntityIds: string[] }) =>
    canOpenActiveHaRoomSection ? (
      <button
        type="button"
        className="cx-rooms-icon-button"
        onClick={() => openSectionEditor(section)}
        aria-label={rt('editSection', { section: section.label })}
        title={rt('editSection', { section: section.label })}
      >
        <Pencil size={16} aria-hidden="true" />
      </button>
    ) : undefined;

  // How many tiles or rows the section holds, as Home counts its groups: a
  // bare number, since one device can bring several entities.
  const formatSectionMeta = (count: number, unavailableCount: number, shown?: number) =>
    [
      count > 0
        ? shown !== undefined && shown < count
          ? rt('shownOfTotal', { shown, total: count })
          : formatNumber(count)
        : null,
      unavailableCount > 0
        ? rt(unavailableCount === 1 ? 'unavailableHiddenOne' : 'unavailableHiddenMany', { count: unavailableCount })
        : null,
    ]
      .filter(Boolean)
      .join(' · ') || undefined;

  // A section with nothing on screen says which of three things is true: its
  // devices are unavailable, the owner hid them, or the room has none.
  const renderSectionEmpty = (section: Pick<RoomSectionView, 'id' | 'label' | 'editEntityIds' | 'unavailableCount' | 'hiddenCount' | 'emptyTitle' | 'emptyDescription'>) => {
    if (section.unavailableCount > 0 && section.hiddenCount === 0) {
      return <p className="cx-rooms-note">{rt('sectionUnavailableDescription')}</p>;
    }
    if (section.hiddenCount > 0) {
      return (
        <p className="cx-rooms-note">
          {rt(section.hiddenCount === 1 ? 'hiddenDeviceOne' : 'hiddenDeviceMany', { count: section.hiddenCount })}
        </p>
      );
    }
    return (
      <div className="cx-rooms-empty">
        <p className="cx-rooms-empty__text">
          <span className="cx-rooms-empty__title">{section.emptyTitle}</span>
          {section.emptyDescription}
        </p>
        {canOpenActiveHaRoomSection ? (
          <button type="button" className="cx-header-button" onClick={() => openSectionEditor(section, 'add')}>
            <Plus size={16} aria-hidden="true" />
            {rt('addDevices')}
          </button>
        ) : null}
      </div>
    );
  };

  const toggleSectionExpanded = (sectionId: string) =>
    setExpandedSectionIds((current) => ({ ...current, [sectionId]: !current[sectionId] }));

  const renderMoreButton = (sectionId: string, total: number, limit: number) => {
    if (total <= limit) return null;
    const isExpanded = Boolean(expandedSectionIds[sectionId]);
    return (
      <button
        type="button"
        className="cx-link-button cx-rooms-more"
        aria-expanded={isExpanded}
        onClick={() => toggleSectionExpanded(sectionId)}
      >
        {isExpanded ? rt('showFewer') : rt('showAllCount', { count: total })}
      </button>
    );
  };

  const renderTileSection = (section: RoomSectionView | undefined) => {
    if (!section) return null;
    const headingId = `rooms-section-${section.id}`;
    const isExpanded = Boolean(expandedSectionIds[section.id]);
    const shownTiles = isExpanded ? section.tiles : section.tiles.slice(0, ROOM_TILE_PREVIEW_LIMIT);
    return (
      <section
        key={section.id}
        data-room-section={section.id}
        aria-labelledby={headingId}
        className="rooms-surface cx-rooms-section"
      >
        <SectionHeader
          id={headingId}
          title={section.label}
          meta={formatSectionMeta(section.tiles.length, section.unavailableCount)}
          action={renderSectionEditButton(section)}
        />
        {section.tiles.length > 0 ? (
          <>
            <TileGrid label={section.label}>{shownTiles.map(renderRoomTile)}</TileGrid>
            {renderMoreButton(section.id, section.tiles.length, ROOM_TILE_PREVIEW_LIMIT)}
          </>
        ) : (
          renderSectionEmpty(section)
        )}
      </section>
    );
  };

  /**
   * Sensors are read-only numbers, so they get rows rather than tiles, and a
   * row opens the sensor's detail the way a tile's body does.
   */
  const sensorSection = React.useMemo(() => {
    const allEntityIds = getRoomSectionEntityIds('sensors', activeBuckets);
    const items = disambiguateEntityLabels(
      visibleActiveBuckets.sensors.map((entityId) => ({
        entityId,
        name: getEntityFriendlyName(entityId, haStates[entityId]),
      })),
    ).map<RoomSensorStripItem>((entry) => ({
      entityId: entry.entityId,
      label: entry.label,
      fullName: entry.fullName,
      reading: resolveEntityReading(entry.entityId, haStates[entry.entityId]),
    }));
    return {
      id: 'sensors',
      label: rt('sensors'),
      items,
      editEntityIds: uniqueStrings(allEntityIds),
      unavailableCount: allEntityIds.filter(
        (entityId) => unavailableActiveRoomEntityIds.has(entityId) && !hiddenActiveRoomEntityIds.has(entityId),
      ).length,
      hiddenCount: allEntityIds.filter(
        (entityId) => hiddenActiveRoomEntityIds.has(entityId) && !unavailableActiveRoomEntityIds.has(entityId),
      ).length,
      emptyTitle: rt('noSensors'),
      emptyDescription: rt('sensorsEmptyDescription'),
    };
  }, [activeBuckets, haStates, hiddenActiveRoomEntityIds, rt, unavailableActiveRoomEntityIds, visibleActiveBuckets.sensors]);

  const renderSensorSection = () => {
    const limit = resolveRoomSensorStripLimit(roomsGridBreakpoint);
    const isExpanded = Boolean(expandedSectionIds.sensors);
    const shownItems = isExpanded ? sensorSection.items : sensorSection.items.slice(0, limit);
    return (
      <section
        key="sensors"
        data-room-section="sensors"
        data-room-section-density="strip"
        aria-labelledby="rooms-section-sensors"
        className="rooms-surface cx-rooms-section"
      >
        <SectionHeader
          id="rooms-section-sensors"
          title={sensorSection.label}
          meta={formatSectionMeta(sensorSection.items.length, sensorSection.unavailableCount, shownItems.length)}
          action={renderSectionEditButton(sensorSection)}
        />
        {sensorSection.items.length > 0 ? (
          <>
            <RoomSensorStrip
              items={shownItems}
              rt={rt}
              onOpen={(entityId) => onOpenEntity?.(entityId)}
              formatNumber={(value) => formatNumber(value, { maximumFractionDigits: 1 })}
            />
            {renderMoreButton('sensors', sensorSection.items.length, limit)}
          </>
        ) : (
          renderSectionEmpty(sensorSection)
        )}
      </section>
    );
  };

  const hasSectionContent = (sectionId: string) =>
    sectionId === 'sensors'
      ? sensorSection.items.length > 0
      : (roomSections.get(sectionId)?.tiles.length ?? 0) > 0;

  // The catch-all section only takes room when it shows something, or when the
  // owner hid something in it and may want it back.
  const isSectionWorthShowing = (sectionId: string) => {
    // Comfort devices drawn as panels above leave no empty section behind.
    if (sectionId === 'clima' && roomPanelEntityIds.length > 0 && !hasSectionContent('clima')) return false;
    if (hasSectionContent(sectionId)) return true;
    // An empty section, with its "add devices", is for setting the room up:
    // it shows while the page is edited, or when it hides something.
    if (isEditMode) return sectionId !== 'accessories' || (roomSections.get('accessories')?.hiddenCount ?? 0) > 0;
    const section = roomSections.get(sectionId);
    return (section?.hiddenCount ?? 0) > 0 || (section?.unavailableCount ?? 0) > 0;
  };

  const renderSectionById = (sectionId: string) =>
    sectionId === 'sensors' ? renderSensorSection() : renderTileSection(roomSections.get(sectionId));

  // A phone reads the room top to bottom: what needs attention first (an
  // unlocked door, something playing), then comfort, lights and the rest.
  // Sections with nothing to show wait at the end.
  const mobileSectionOrder = isSecurityAlert
    ? ['security', 'clima', 'lights', 'switches', 'sensors', 'media', 'accessories']
    : isAnyMediaActive
      ? ['media', 'clima', 'lights', 'switches', 'sensors', 'security', 'accessories']
      : ['clima', 'lights', 'switches', 'sensors', 'media', 'security', 'accessories'];

  // ── Section editor sheet ─────────────────────────────────────────────────

  const renderTargetText = (target: RoomSectionDeviceTarget, extra?: string) => (
    <span className="cx-rooms-row__text">
      <span className="cx-rooms-row__name">{formatGroupTitle(target.name)}</span>
      <span className="cx-rooms-row__meta">
        {[hasDistinctDeviceName(target) ? target.deviceName : null, extra ?? target.subtitle].filter(Boolean).join(' · ')}
      </span>
    </span>
  );

  const renderTargetIcon = (domain: string) => {
    const Icon = iconForDomain(domain);
    return (
      <span className="cx-edit-row__icon" aria-hidden="true">
        <Icon size={18} strokeWidth={2} />
      </span>
    );
  };

  const renderEntityVisibilityRow = (entity: RoomSectionDeviceEntityTarget) => (
    <li key={entity.entityId} className="cx-edit-row">
      {renderTargetIcon(entity.domain)}
      <span className="cx-rooms-row__text">
        <span className="cx-rooms-row__name">{entity.name}</span>
        <span className="cx-rooms-row__meta">{entity.status}</span>
      </span>
      <Switch
        checked={entity.isVisible}
        onChange={() => toggleRoomEntityVisibility(entity.entityId)}
        label={rt('showInRoom', { name: entity.name })}
        disabled={sectionActionBusy}
      />
    </li>
  );

  const renderSectionTarget = (target: RoomSectionDeviceTarget) => {
    const isSelected = Boolean(selectedSectionTargetIds[target.id]);
    const visibleCount = target.entities.filter((entity) => entity.isVisible).length;
    const countLabel =
      target.entities.length > 1
        ? `${rt('visibleCount', { visible: visibleCount, total: target.entities.length })} · ${target.domains
            .map((domain) => formatDomainLabel(domain, rt))
            .join(' / ')}`
        : undefined;

    // Selecting: the whole row is one button and holds no other control.
    if (isSectionTargetSelectionMode) {
      return (
        <li key={target.id}>
          <button
            type="button"
            className="cx-rooms-select-row"
            aria-pressed={isSelected}
            onClick={() => toggleSectionTargetSelection(target.id)}
            disabled={sectionActionBusy}
          >
            <span className="cx-rooms-check" aria-hidden="true">
              {isSelected ? <Check size={14} strokeWidth={3} /> : null}
            </span>
            {renderTargetIcon(target.domains[0] ?? '')}
            {renderTargetText(target, countLabel)}
          </button>
        </li>
      );
    }

    const onlyEntity = target.entities.length === 1 ? target.entities[0] : undefined;
    if (onlyEntity) {
      return renderEntityVisibilityRow(onlyEntity);
    }

    return (
      <li key={target.id} className="cx-rooms-device">
        <div className="cx-rooms-device__header">
          <span className="cx-rooms-row__name">{formatGroupTitle(target.name)}</span>
          <span className="cx-rooms-row__meta">
            {[hasDistinctDeviceName(target) ? target.deviceName : null, countLabel].filter(Boolean).join(' · ')}
          </span>
        </div>
        <ul className="cx-rooms-device__entities">{target.entities.map(renderEntityVisibilityRow)}</ul>
      </li>
    );
  };

  /**
   * Where a lockout is named.
   *
   * It lives inside the Lights section editor, which is the surface the user
   * already opens to say what belongs in that section, rather than in a new
   * settings page nobody would find. The room-level row covers the common case
   * — one automation holding every light in a hallway — and a per-light row
   * overrides it.
   */
  const renderLightLockoutEditor = () => {
    if (!editingRoomSection || editingRoomSection.id !== 'lights') return null;
    if (isSectionTargetSelectionMode || !activeRoomAreaId) return null;

    const lightEntityIds = getRoomSectionEntityIds('lights', activeBuckets);
    if (lightEntityIds.length === 0) return null;

    const buildOptions = (
      referenceEntityId: string,
      candidateIds: string[],
      selectedId: string | undefined,
    ): GlassDropdownOption[] => {
      const ordered = suggestLockoutCandidates(referenceEntityId, candidateIds);
      const shortlist = ordered.slice(0, LOCKOUT_PICKER_LIMIT);
      if (selectedId && !shortlist.includes(selectedId)) shortlist.unshift(selectedId);
      return [
        { id: '', name: rt('lockoutNone') },
        ...shortlist.map((entityId) => ({
          id: entityId,
          name: `${getEntityFriendlyName(entityId, haStates[entityId])} · ${entityId}`,
        })),
      ];
    };

    const renderBindingRow = (
      key: string,
      title: string,
      referenceEntityId: string,
      binding: LockoutBinding | undefined,
      inheritedFromRoom: boolean,
      commit: (next: LockoutBinding | null) => void,
    ) => {
      const holdOptions = buildOptions(referenceEntityId, lockoutHoldCandidateIds, binding?.holdEntityId);
      const timerOptions = buildOptions(referenceEntityId, lockoutTimerCandidateIds, binding?.timerEntityId);
      const holdSelected = holdOptions.find((option) => option.id === (binding?.holdEntityId ?? '')) ?? holdOptions[0] ?? null;
      const timerSelected = timerOptions.find((option) => option.id === (binding?.timerEntityId ?? '')) ?? timerOptions[0] ?? null;
      return (
        <div key={key} className="min-w-0 border-b border-[color:var(--ui-separator)] pb-3 last:border-0 last:pb-0">
          <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{title}</p>
          {inheritedFromRoom ? (
            <p className="mt-0.5 truncate text-xs text-[color:var(--ui-text-secondary)]">{rt('lockoutInherited')}</p>
          ) : null}
          <div className="mt-2 grid min-w-0 gap-2">
            <GlassDropdown
              size="compact"
              portalZIndex={280}
              label={rt('lockoutHoldEntity')}
              options={holdOptions}
              selected={holdSelected}
              onChange={(option) =>
                commit(option.id ? { holdEntityId: option.id, timerEntityId: binding?.timerEntityId } : null)
              }
            />
            <GlassDropdown
              size="compact"
              portalZIndex={280}
              label={rt('lockoutTimerEntity')}
              options={timerOptions}
              selected={timerSelected}
              disabled={!binding?.holdEntityId}
              onChange={(option) => {
                if (!binding?.holdEntityId) return;
                commit(
                  option.id
                    ? { holdEntityId: binding.holdEntityId, timerEntityId: option.id }
                    : { holdEntityId: binding.holdEntityId },
                );
              }}
            />
          </div>
        </div>
      );
    };

    const roomBinding = lightLockoutConfig.byRoom[activeRoomAreaId];

    return (
      <section className="cx-rooms-form" aria-labelledby="rooms-lockout-title">
        <h3 id="rooms-lockout-title" className="cx-rooms-subheading">{rt('lockoutTitle')}</h3>
        <p className="cx-rooms-hint">{rt('lockoutDescription')}</p>
        {lightLockoutSaveState === 'error' ? <p className="cx-rooms-error">{rt('lockoutSaveFailed')}</p> : null}
        {lightLockoutSaveState === 'readonly' ? <p className="cx-rooms-hint">{rt('lockoutReadOnly')}</p> : null}
        {renderBindingRow(
          'room',
          rt('lockoutRoomScope'),
          lightEntityIds[0] ?? activeRoomAreaId,
          roomBinding,
          false,
          (next) => void setRoomLockoutBinding(activeRoomAreaId, next),
        )}
        {lightEntityIds.map((entityId) => {
          const perLight = lightLockoutConfig.byLight[entityId];
          return renderBindingRow(
            entityId,
            getEntityFriendlyName(entityId, haStates[entityId]),
            entityId,
            perLight ?? roomBinding,
            !perLight && Boolean(roomBinding?.holdEntityId),
            (next) => void setLightLockoutBinding(entityId, next),
          );
        })}
        {/* The ordering is a sorting aid, never a decision: nothing here is
            pre-selected on the strength of a name. */}
        <p className="cx-rooms-hint">{rt('lockoutSuggested')}</p>
      </section>
    );
  };

  const renderSectionBackButton = () => (
    <button
      type="button"
      className="cx-link-button cx-rooms-back"
      onClick={() => {
        setSectionEditorPane('list');
        setSectionActionError(null);
      }}
      disabled={sectionActionBusy}
    >
      <ChevronLeft size={16} aria-hidden="true" />
      {rt('backTo', { section: editingRoomSection?.label ?? '' })}
    </button>
  );

  const renderSectionListPane = () => {
    const selectedCount = selectedSectionTargets.length;
    const hasSelection = selectedCount > 0;
    const defaultMoveAreaId =
      effectiveHaAreas.find((area) => area.area_id !== activeRoomTab?.id)?.area_id ?? '';
    return (
      <>
        <div className="cx-rooms-toolbar" role="toolbar" aria-label={rt('editSection', { section: editingRoomSection?.label ?? '' })}>
          {isSectionTargetSelectionMode ? (
            <>
              <span className="cx-rooms-toolbar__status" aria-live="polite">
                {hasSelection ? rt(selectedCount === 1 ? 'selectedOne' : 'selectedMany', { count: selectedCount }) : rt('selectDevices')}
              </span>
              <button
                type="button"
                className="cx-header-button"
                onClick={() => {
                  setSectionEditorPane('move');
                  setSectionMoveTargetAreaId((current) => current || defaultMoveAreaId);
                  setSectionActionError(null);
                }}
                disabled={!hasSelection || sectionActionBusy || effectiveHaAreas.length <= 1}
              >
                <Move size={16} aria-hidden="true" />
                {rt('move')}
              </button>
              <button
                type="button"
                className="cx-rooms-danger-button"
                onClick={() => void assignSectionTargetsToArea(selectedSectionTargets, null)}
                disabled={!hasSelection || sectionActionBusy}
              >
                <Trash2 size={16} aria-hidden="true" />
                {rt('removeFromRoom')}
              </button>
              <button
                type="button"
                className="cx-primary-button"
                onClick={cancelSectionTargetSelection}
                disabled={sectionActionBusy}
              >
                {rt('done')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="cx-header-button"
                onClick={() => {
                  setSectionEditorPane('add');
                  setSectionDeviceSearch('');
                  setSelectedSectionAddTargetIds({});
                  setSectionActionError(null);
                }}
                disabled={sectionActionBusy}
              >
                <Plus size={16} aria-hidden="true" />
                {rt('addDevices')}
              </button>
              <button
                type="button"
                className="cx-header-button"
                onClick={enterSectionSelectionMode}
                disabled={sectionActionBusy || sectionEditTargets.length === 0}
              >
                <ListChecks size={16} aria-hidden="true" />
                {rt('select')}
              </button>
            </>
          )}
        </div>
        {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
        {sectionEditTargets.length > 0 ? (
          <p className="cx-rooms-hint">{isSectionTargetSelectionMode ? rt('selectHint') : rt('editorHint')}</p>
        ) : null}
        {renderLightLockoutEditor()}
        {sectionEditTargets.length > 0 ? (
          <ul className="cx-rooms-list">{sectionEditTargets.map(renderSectionTarget)}</ul>
        ) : (
          <div className="cx-rooms-empty">
            <p className="cx-rooms-empty__text">
              <span className="cx-rooms-empty__title">{rt('emptySection')}</span>
              {rt('emptySectionAction')}
            </p>
          </div>
        )}
      </>
    );
  };

  const renderSectionAddPane = () => {
    const selectedAddCount = selectedSectionAddTargets.length;
    const canAddSelectedTargets = activeRoomTab?.source === 'ha' && selectedAddCount > 0;
    const addLabel =
      selectedAddCount === 0
        ? rt('selectDevices')
        : selectedAddCount === 1
          ? rt('addDeviceOne')
          : rt('addDeviceMany', { count: selectedAddCount });
    return (
      <>
        {renderSectionBackButton()}
        <h3 className="cx-rooms-subheading">{rt('addDevice')}</h3>
        <label className="cx-rooms-field">
          <span className="sr-only">{rt('searchDevice')}</span>
          <span className="relative block">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-secondary)]" />
            <input
              type="search"
              value={sectionDeviceSearch}
              onChange={(event) => setSectionDeviceSearch(event.target.value)}
              className={`${ROOM_FORM_INPUT_CLASS} cx-rooms-input--search`}
              placeholder={rt('searchDevice')}
            />
          </span>
        </label>
        {selectedAddCount > 0 ? (
          <div className="cx-rooms-toolbar">
            <span className="cx-rooms-toolbar__status" aria-live="polite">
              {rt(selectedAddCount === 1 ? 'selectedOne' : 'selectedMany', { count: selectedAddCount })}
            </span>
            <button
              type="button"
              className="cx-link-button"
              onClick={() => {
                setSelectedSectionAddTargetIds({});
                setSectionActionError(null);
              }}
              disabled={sectionActionBusy}
            >
              {rt('clear')}
            </button>
          </div>
        ) : null}
        {visibleSectionAddCandidates.length > 0 ? (
          <ul className="cx-rooms-list">
            {visibleSectionAddCandidates.map((target) => {
              const areaLabel = target.areaId ? areaById.get(target.areaId)?.name ?? rt('otherRoom') : rt('noRoom');
              const isSelected = Boolean(selectedSectionAddTargetIds[target.id]);
              return (
                <li key={target.id}>
                  <button
                    type="button"
                    className="cx-rooms-select-row"
                    onClick={() => toggleSectionAddTargetSelection(target.id)}
                    disabled={sectionActionBusy}
                    aria-pressed={isSelected}
                  >
                    <span className="cx-rooms-check" aria-hidden="true">
                      {isSelected ? <Check size={14} strokeWidth={3} /> : null}
                    </span>
                    {renderTargetIcon(target.domains[0] ?? '')}
                    {renderTargetText(target, `${areaLabel} · ${target.subtitle}`)}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="cx-rooms-empty">
            <p className="cx-rooms-empty__text">
              <span className="cx-rooms-empty__title">{rt('noDevicesAvailable')}</span>
              {rt('noDevicesSearchDescription')}
            </p>
          </div>
        )}
        {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
        <button
          type="button"
          className="cx-primary-button"
          onClick={async () => {
            if (!canAddSelectedTargets || !activeRoomTab) {
              return;
            }
            // A device already in this room was only hidden: showing it again
            // is all adding it means.
            selectedSectionAddTargets
              .filter((target) => target.areaId === activeRoomTab.id)
              .forEach((target) => {
                target.entityIds.forEach((entityId) => {
                  if (hiddenActiveRoomEntityIds.has(entityId)) {
                    toggleRoomEntityVisibility(entityId);
                  }
                });
              });
            const targetsToAssign = selectedSectionAddTargets.filter((target) => target.areaId !== activeRoomTab.id);
            const success =
              targetsToAssign.length === 0 ? true : await assignSectionTargetsToArea(targetsToAssign, activeRoomTab.id);
            if (success) {
              setSelectedSectionAddTargetIds({});
              setSectionEditorPane('list');
            }
          }}
          disabled={!canAddSelectedTargets || sectionActionBusy}
        >
          <Plus size={16} aria-hidden="true" />
          {sectionActionBusy ? rt('adding') : addLabel}
        </button>
      </>
    );
  };

  const renderSectionMovePane = () => {
    const selectedCount = selectedSectionTargets.length;
    const canMove = selectedCount > 0 && Boolean(sectionMoveTargetAreaId) && sectionMoveTargetAreaId !== activeRoomTab?.id;
    return (
      <>
        {renderSectionBackButton()}
        <h3 className="cx-rooms-subheading">{rt('moveDevices')}</h3>
        <p className="cx-rooms-hint">
          {selectedSectionTargets.map((target) => formatGroupTitle(target.name)).join(', ')}
        </p>
        <ul className="cx-rooms-list" aria-label={rt('destinationRoom')}>
          {effectiveHaAreas.map((area) => {
            const isCurrentRoom = area.area_id === activeRoomTab?.id;
            const isSelectedArea = sectionMoveTargetAreaId === area.area_id;
            return (
              <li key={area.area_id}>
                <button
                  type="button"
                  className="cx-rooms-select-row"
                  aria-pressed={isSelectedArea}
                  onClick={() => {
                    setSectionMoveTargetAreaId(area.area_id);
                    setSectionActionError(null);
                  }}
                  disabled={isCurrentRoom || sectionActionBusy}
                >
                  <span className="cx-rooms-check" aria-hidden="true">
                    {isSelectedArea ? <Check size={14} strokeWidth={3} /> : null}
                  </span>
                  <span className="cx-rooms-row__text">
                    <span className="cx-rooms-row__name">{area.name}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
        <button
          type="button"
          className="cx-primary-button"
          onClick={async () => {
            if (!canMove) {
              setSectionActionError(rt('destinationRequired'));
              return;
            }
            const success = await assignSectionTargetsToArea(selectedSectionTargets, sectionMoveTargetAreaId);
            if (success) {
              setSectionEditorPane('list');
              setSectionMoveTargetAreaId('');
            }
          }}
          disabled={!canMove || sectionActionBusy}
        >
          <Move size={16} aria-hidden="true" />
          {sectionActionBusy ? rt('moving') : rt(selectedCount === 1 ? 'moveDeviceOne' : 'moveDevices')}
        </button>
      </>
    );
  };

  const renderSectionEditor = () => {
    if (!canManageRooms || !editingRoomSection) {
      return null;
    }
    const deviceCount = sectionEditTargets.length;
    return (
      <DetailSheet
        open
        onClose={closeSectionEditor}
        title={editingRoomSection.label}
        subtitle={`${activeRoomTitle} · ${rt(deviceCount === 1 ? 'deviceCountOne' : 'deviceCountMany', { count: deviceCount })}`}
        icon={Layers}
        closeLabel={rt('close')}
      >
        {sectionEditorPane === 'add'
          ? renderSectionAddPane()
          : sectionEditorPane === 'move'
            ? renderSectionMovePane()
            : renderSectionListPane()}
      </DetailSheet>
    );
  };

  // ── Room manager ─────────────────────────────────────────────────────────

  const isEditingRoom = editingRoom !== null;
  const isEditingHaRoom = editingRoom?.source === 'ha';
  const isRoomFormBusy = editingRoom?.source === 'ha'
    ? areaActionById[editingRoom.id] === 'saving'
    : isCreatingRoom;
  // Offline, nothing new can be made; renaming or deleting a room this browser
  // already keeps still works.
  const isRoomFormDisabled = !isEditingRoom && !canUseHaAreaForm;
  const showAreaDetailsControl = canUseHaAreaForm && (!isEditingRoom || isEditingHaRoom);
  const roomFormTitle = isEditingRoom ? rt('editRoom') : rt('newRoom');
  const roomFormBadge = isEditingRoom && !isEditingHaRoom ? rt('local') : rt('areaHa');
  const roomFormPrimaryLabel = isEditingRoom
    ? isRoomFormBusy
      ? rt('saving')
      : rt('save')
    : isRoomFormBusy
      ? rt('creating')
      : rt('create');

  const renderRoomManager = () => (
    <DetailSheet
      open={isManageOpen && canManageRooms}
      onClose={() => setIsManageOpen(false)}
      title={rt('manageRooms')}
      icon={House}
      closeLabel={rt('close')}
    >
      <form
        className="cx-rooms-form"
        aria-labelledby="rooms-room-form-title"
        onSubmit={(event) => {
          event.preventDefault();
          void submitRoomForm();
        }}
      >
        <div className="cx-rooms-form__head">
          <h3 id="rooms-room-form-title" className="cx-rooms-subheading">{roomFormTitle}</h3>
          <span className="cx-rooms-badge">{roomFormBadge}</span>
        </div>
        <label className="cx-rooms-field">
          {rt('roomName')}
          <input
            value={newRoomName}
            onChange={(event) => {
              setNewRoomName(event.target.value);
              setRoomCreateError(null);
            }}
            placeholder={rt('roomExample')}
            className={ROOM_FORM_INPUT_CLASS}
            disabled={isRoomFormDisabled}
          />
        </label>
        {showAreaDetailsControl ? (
          <>
            <button
              type="button"
              className="cx-rooms-disclosure"
              onClick={() => setIsAreaCreateDetailsOpen((current) => !current)}
              aria-expanded={isAreaCreateDetailsOpen}
            >
              <ChevronRight size={16} aria-hidden="true" />
              {rt('areaDetails')}
            </button>
            {isAreaCreateDetailsOpen ? (
              <div className="cx-rooms-fields">
                <div className="cx-rooms-field">
                  <span>{rt('floor')}</span>
                  <GlassDropdown
                    ariaLabel={rt('floor')}
                    portalZIndex={280}
                    options={[
                      { id: '', name: rt('noFloor') },
                      ...effectiveHaFloors.map<GlassDropdownOption>((floor) => ({ id: floor.floor_id, name: floor.name })),
                    ]}
                    selected={
                      areaCreationDraft.floorId
                        ? { id: areaCreationDraft.floorId, name: effectiveHaFloors.find((floor) => floor.floor_id === areaCreationDraft.floorId)?.name ?? areaCreationDraft.floorId }
                        : { id: '', name: rt('noFloor') }
                    }
                    onChange={(option) =>
                      setAreaCreationDraft((current) => ({ ...current, floorId: option.id }))
                    }
                  />
                </div>
                <label className="cx-rooms-field">
                  {rt('icon')}
                  <input
                    value={areaCreationDraft.icon}
                    onChange={(event) =>
                      setAreaCreationDraft((current) => ({ ...current, icon: event.target.value }))
                    }
                    placeholder="mdi:sofa"
                    className={ROOM_FORM_INPUT_CLASS}
                  />
                </label>
                <label className="cx-rooms-field">
                  {rt('aliases')}
                  <input
                    value={areaCreationDraft.aliases}
                    onChange={(event) =>
                      setAreaCreationDraft((current) => ({ ...current, aliases: event.target.value }))
                    }
                    placeholder={rt('aliasesExample')}
                    className={ROOM_FORM_INPUT_CLASS}
                  />
                  <span className="cx-rooms-hint">{rt('aliasesDescription')}</span>
                </label>
                <label className="cx-rooms-field">
                  {rt('image')}
                  <input
                    value={areaCreationDraft.picture}
                    onChange={(event) =>
                      setAreaCreationDraft((current) => ({ ...current, picture: event.target.value }))
                    }
                    placeholder="/local/rooms/studio.jpg"
                    className={ROOM_FORM_INPUT_CLASS}
                  />
                </label>
                <label className="cx-rooms-field">
                  {rt('temperatureEntity')}
                  <input
                    list="room-temperature-entities"
                    value={areaCreationDraft.temperatureEntityId}
                    onChange={(event) =>
                      setAreaCreationDraft((current) => ({
                        ...current,
                        temperatureEntityId: event.target.value,
                      }))
                    }
                    placeholder="sensor.studio_temperature"
                    className={ROOM_FORM_INPUT_CLASS}
                  />
                </label>
                <label className="cx-rooms-field">
                  {rt('humidityEntity')}
                  <input
                    list="room-humidity-entities"
                    value={areaCreationDraft.humidityEntityId}
                    onChange={(event) =>
                      setAreaCreationDraft((current) => ({
                        ...current,
                        humidityEntityId: event.target.value,
                      }))
                    }
                    placeholder="sensor.studio_humidity"
                    className={ROOM_FORM_INPUT_CLASS}
                  />
                </label>
              </div>
            ) : null}
          </>
        ) : null}
        {roomCreateError ? (
          <p className="cx-rooms-error" role="alert">{roomCreateError}</p>
        ) : (
          <p className="cx-rooms-hint">
            {isEditingRoom
              ? isEditingHaRoom
                ? rt('currentHaArea')
                : rt('browserEditStorage')
              : !canUseHaAreaForm
                ? rt('addRoomOffline')
                : isLoadingAreaMetadata
                  ? rt('loadingFloors')
                  : rt('roomSavedToHa')}
          </p>
        )}
        <div className="cx-rooms-actions">
          <button type="submit" className="cx-primary-button" disabled={isRoomFormBusy || isRoomFormDisabled}>
            {isEditingRoom ? <Save size={16} aria-hidden="true" /> : <CirclePlus size={16} aria-hidden="true" />}
            {roomFormPrimaryLabel}
          </button>
          {isEditingRoom ? (
            <button type="button" className="cx-header-button" onClick={resetRoomForm} disabled={isRoomFormBusy}>
              <X size={16} aria-hidden="true" />
              {rt('cancel')}
            </button>
          ) : null}
        </div>
      </form>

      {canUseHaAreaForm ? (
        <>
          <datalist id="room-temperature-entities">
            {temperatureEntityOptions.map((entity) => (
              <option key={entity.entityId} value={entity.entityId}>
                {entity.name}
              </option>
            ))}
          </datalist>
          <datalist id="room-humidity-entities">
            {humidityEntityOptions.map((entity) => (
              <option key={entity.entityId} value={entity.entityId}>
                {entity.name}
              </option>
            ))}
          </datalist>
        </>
      ) : null}

      {/*
        The header switch only appears for a home that already has more than
        one property. This is the way in for a home whose floor names give the
        derivation nothing to work with, so a wrong grouping stays correctable
        without a new control on the page.
      */}
      {effectiveHaFloors.length > 0 ? (
        <button type="button" className="cx-header-button" onClick={() => setIsPropertyLayerOpen(true)}>
          <Building2 size={16} aria-hidden="true" />
          {rt('manageProperties')}
        </button>
      ) : null}

      <section className="flex flex-col gap-2.5" aria-labelledby="rooms-existing-title">
        <SectionHeader id="rooms-existing-title" as="h3" title={rt('existingRooms')} meta={String(allRoomTabs.length)} />
        <ul className="cx-rooms-list">
          {allRoomTabs.map((tab) => {
            const haArea = tab.source === 'ha' ? effectiveHaAreas.find((area) => area.area_id === tab.id) ?? null : null;
            const areaAction = areaActionById[tab.id];
            const areaError = areaErrorById[tab.id];
            const isBusy = Boolean(areaAction);
            return (
              <li key={`manager-${tab.id}`} className="cx-edit-row">
                <span className="cx-rooms-row__text">
                  <span className="cx-rooms-row__name">{tab.name}</span>
                  <span className="cx-rooms-row__meta">
                    {areaAction
                      ? areaAction === 'saving'
                        ? rt('savingArea')
                        : rt('deletingArea')
                      : areaError ?? (tab.source === 'ha' ? rt('haAreaShort') : rt('local'))}
                  </span>
                </span>
                <span className="cx-edit-row__controls">
                  <button
                    type="button"
                    className="cx-rooms-icon-button"
                    onClick={() => startEditRoom(tab, haArea)}
                    disabled={isBusy || (tab.source === 'ha' && !haArea)}
                    aria-label={`${tab.source === 'ha' ? rt('editHaArea') : rt('editRoom')}: ${tab.name}`}
                    aria-pressed={editingRoom?.id === tab.id}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="cx-rooms-icon-button"
                    data-danger
                    onClick={() => setRoomDeleteCandidate({ id: tab.id, name: haArea?.name || tab.name, source: tab.source })}
                    disabled={isBusy || (tab.source === 'ha' && !onCallApi)}
                    aria-label={`${tab.source === 'ha' ? rt('deleteHaArea') : rt('deleteRoom')}: ${tab.name}`}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="cx-rooms-hint">{rt('roomStorageDescription')}</p>
      </section>
    </DetailSheet>
  );

  const renderRoomDeleteDialog = () => {
    const candidate = roomDeleteCandidate;
    const isDeleting = candidate ? areaActionById[candidate.id] === 'deleting' : false;
    return (
      <GlassModal
        isOpen={Boolean(candidate)}
        onClose={() => setRoomDeleteCandidate(null)}
        eyebrow={candidate?.source === 'ha' ? rt('deleteHaArea') : rt('deleteRoom')}
        title={candidate?.name ?? ''}
        description={
          candidate
            ? candidate.source === 'ha'
              ? rt('areaDeleteConfirm', { name: candidate.name })
              : rt('roomDeleteConfirm', { name: candidate.name })
            : undefined
        }
        size="sm"
        closeLabel={rt('cancel')}
        dismissible={!isDeleting}
        footerClassName="grid grid-cols-2"
        footer={
          <>
            <button type="button" className="cx-header-button" onClick={() => setRoomDeleteCandidate(null)} disabled={isDeleting}>
              {rt('cancel')}
            </button>
            <button
              type="button"
              className="cx-rooms-danger-button"
              onClick={() => {
                if (!candidate) return;
                if (candidate.source === 'ha') {
                  void removeHaArea(candidate.id);
                } else {
                  removeCustomRoom(candidate.id);
                }
              }}
              disabled={isDeleting}
            >
              <Trash2 size={16} aria-hidden="true" />
              {isDeleting ? rt('deleting') : rt('delete')}
            </button>
          </>
        }
      >
        {candidate && areaErrorById[candidate.id] ? (
          <p className="cx-rooms-error" role="alert">{areaErrorById[candidate.id]}</p>
        ) : null}
      </GlassModal>
    );
  };

  // ── Floors ───────────────────────────────────────────────────────────────

  const chooseFloor = (floorId: string) => {
    setSelectedFloorId(floorId);
    setIsFloorLayerOpen(false);
  };

  const renderFloorForm = ({
    draft,
    onChange,
    onSubmit,
    onCancel,
    busy,
    submitLabel,
    error,
    extraActions,
    title,
  }: {
    draft: FloorDraft;
    onChange: (next: FloorDraft) => void;
    onSubmit: () => void;
    onCancel: () => void;
    busy: boolean;
    submitLabel: string;
    error?: string | null;
    extraActions?: React.ReactNode;
    title: string;
  }) => (
    <form
      className="cx-rooms-form"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="cx-rooms-field">
        {rt('floorName')}
        <input
          value={draft.name}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
          className={ROOM_FORM_INPUT_CLASS}
          placeholder={rt('floorExample')}
          autoFocus
        />
      </label>
      <div className="cx-rooms-fields">
        <label className="cx-rooms-field">
          {rt('voiceAliases')}
          <input
            value={draft.aliases}
            onChange={(event) => onChange({ ...draft, aliases: event.target.value })}
            className={ROOM_FORM_INPUT_CLASS}
          />
        </label>
        <label className="cx-rooms-field">
          {rt('floorLevelLabel')}
          <input
            value={draft.level}
            inputMode="numeric"
            onChange={(event) => onChange({ ...draft, level: event.target.value })}
            className={ROOM_FORM_INPUT_CLASS}
            placeholder={rt('floorLevel')}
          />
        </label>
      </div>
      {error ? <p className="cx-rooms-error" role="alert">{error}</p> : null}
      <div className="cx-rooms-actions">
        <button type="submit" className="cx-primary-button" disabled={busy}>
          <Save size={16} aria-hidden="true" />
          {submitLabel}
        </button>
        <button type="button" className="cx-header-button" onClick={onCancel} disabled={busy}>
          <X size={16} aria-hidden="true" />
          {rt('cancel')}
        </button>
      </div>
      {extraActions}
    </form>
  );

  const renderFloorRow = (floor: HaFloorEntry, index: number) => {
    const isSelected = selectedFloorId === floor.floor_id;
    const isEditingFloor = editingFloorId === floor.floor_id;
    const floorAction = floorActionById[floor.floor_id];
    const floorError = floorErrorById[floor.floor_id];
    const floorRoomCount = roomCountByFloorId[floor.floor_id] ?? 0;
    const FloorIcon = getFloorIcon(floor);
    const details = [
      typeof floor.level === 'number' ? rt('floorLevelValue', { level: floor.level }) : null,
      floor.aliases && floor.aliases.length > 0 ? floor.aliases.join(', ') : null,
      `${floorRoomCount} ${rt(floorRoomCount === 1 ? 'roomOne' : 'roomMany')}`,
    ].filter(Boolean).join(' · ');

    return (
      <li key={floor.floor_id} className="cx-rooms-floor-row">
        {isEditingFloor ? (
          renderFloorForm({
            draft: floorDraftById[floor.floor_id] ?? buildFloorDraft(floor),
            onChange: (next) => setFloorDraftById((current) => ({ ...current, [floor.floor_id]: next })),
            onSubmit: () => void saveHaFloor(floor.floor_id),
            onCancel: () => setEditingFloorId(null),
            busy: floorAction === 'saving',
            submitLabel: rt('save'),
            error: floorError,
            title: rt('editFloor'),
            extraActions: (
              <div className="cx-rooms-toolbar">
                <button
                  type="button"
                  className="cx-rooms-icon-button"
                  onClick={() => void reorderHaFloor(floor.floor_id, -1)}
                  disabled={index === 0 || Boolean(floorAction)}
                  aria-label={rt('moveFloorUp')}
                  title={rt('moveFloorUp')}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="cx-rooms-icon-button"
                  onClick={() => void reorderHaFloor(floor.floor_id, 1)}
                  disabled={index === propertyFloors.length - 1 || Boolean(floorAction)}
                  aria-label={rt('moveFloorDown')}
                  title={rt('moveFloorDown')}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <span className="flex-1" />
                <button
                  type="button"
                  className="cx-rooms-danger-button"
                  onClick={() => setFloorDeleteCandidate(floor)}
                  disabled={Boolean(floorAction)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  {rt('deleteFloor')}
                </button>
              </div>
            ),
          })
        ) : (
          <>
            <button
              type="button"
              className="cx-rooms-floor-option"
              aria-pressed={isSelected}
              onClick={() => chooseFloor(floor.floor_id)}
            >
              <span className="cx-rooms-floor-option__icon" aria-hidden="true">
                <FloorIcon size={18} />
              </span>
              <span className="cx-rooms-row__text">
                <span className="cx-rooms-row__name">{floor.name}</span>
                <span className="cx-rooms-row__meta">{details}</span>
              </span>
              {isSelected ? <Check size={18} aria-hidden="true" className="cx-rooms-floor-option__current" /> : null}
            </button>
            {canManageRooms ? (
              <button
                type="button"
                className="cx-rooms-icon-button"
                onClick={() => startEditFloor(floor)}
                disabled={Boolean(floorAction)}
                aria-label={`${rt('editFloor')}: ${floor.name}`}
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
            ) : null}
            {floorError ? <p className="cx-rooms-floor-row__error" role="alert">{floorError}</p> : null}
          </>
        )}
      </li>
    );
  };

  // The rooms "all floors" shows: every room with one property, this
  // property's rooms (and the floorless ones) with several.
  const allFloorsRoomCount = hasMultipleProperties
    ? allRoomTabs.filter((tab) => {
        if (tab.source !== 'ha') return true;
        const floorId = areaById.get(tab.id)?.floor_id;
        return !floorId || propertyFloorIds.has(floorId);
      }).length
    : allRoomTabs.length;

  const renderFloorSheet = () => (
    <DetailSheet
      open={isFloorLayerOpen}
      onClose={() => setIsFloorLayerOpen(false)}
      title={rt('chooseFloor')}
      subtitle={hasMultipleProperties ? propertyLabel(selectedProperty) : undefined}
      icon={Layers}
      closeLabel={rt('close')}
    >
      <ul className="cx-rooms-list" aria-label={rt('floors')}>
        <li className="cx-rooms-floor-row">
          <button
            type="button"
            className="cx-rooms-floor-option"
            aria-pressed={selectedFloorId === 'all'}
            onClick={() => chooseFloor('all')}
          >
            <span className="cx-rooms-floor-option__icon" aria-hidden="true">
              <Layers size={18} />
            </span>
            <span className="cx-rooms-row__text">
              <span className="cx-rooms-row__name">
                {hasMultipleProperties
                  ? rt('allFloorsInProperty', { property: propertyLabel(selectedProperty) })
                  : rt('allFloors')}
              </span>
              <span className="cx-rooms-row__meta">
                {`${allFloorsRoomCount} ${rt(allFloorsRoomCount === 1 ? 'roomOne' : 'roomMany')}`}
              </span>
            </span>
            {selectedFloorId === 'all' ? <Check size={18} aria-hidden="true" className="cx-rooms-floor-option__current" /> : null}
          </button>
        </li>
        {propertyFloors.map(renderFloorRow)}
      </ul>
      {canManageRooms ? (
        isAddingFloor ? (
          renderFloorForm({
            draft: newFloorDraft,
            onChange: (next) => {
              setNewFloorDraft(next);
              setFloorCreateError(null);
            },
            onSubmit: () => void createHaFloor(),
            onCancel: resetFloorCreateForm,
            busy: isCreatingFloor,
            submitLabel: isCreatingFloor ? rt('creating') : rt('create'),
            error: floorCreateError,
            title: rt('newFloor'),
          })
        ) : (
          <div className="cx-rooms-actions">
            <button type="button" className="cx-header-button" onClick={() => setIsAddingFloor(true)}>
              <Plus size={16} aria-hidden="true" />
              {rt('addFloor')}
            </button>
            <button
              type="button"
              className="cx-header-button"
              onClick={() => {
                setIsFloorLayerOpen(false);
                setIsManageOpen(true);
              }}
            >
              <House size={16} aria-hidden="true" />
              {rt('manageRoomsAction')}
            </button>
          </div>
        )
      ) : null}
    </DetailSheet>
  );

  const renderFloorDeleteDialog = () => {
    const candidate = floorDeleteCandidate;
    const isDeleting = candidate ? floorActionById[candidate.floor_id] === 'deleting' : false;
    return (
      <GlassModal
        isOpen={Boolean(candidate)}
        onClose={() => setFloorDeleteCandidate(null)}
        eyebrow={rt('deleteFloorTitle')}
        title={candidate?.name ?? ''}
        description={rt('deleteFloorDescription')}
        size="sm"
        closeLabel={rt('cancel')}
        dismissible={!isDeleting}
        footerClassName="grid grid-cols-2"
        footer={
          <>
            <button type="button" className="cx-header-button" onClick={() => setFloorDeleteCandidate(null)} disabled={isDeleting}>
              {rt('cancel')}
            </button>
            <button
              type="button"
              className="cx-rooms-danger-button"
              onClick={() => {
                if (candidate) void removeHaFloor(candidate);
              }}
              disabled={isDeleting}
            >
              <Trash2 size={16} aria-hidden="true" />
              {isDeleting ? rt('deleting') : rt('delete')}
            </button>
          </>
        }
      >
        {candidate && floorErrorById[candidate.floor_id] ? (
          <p className="cx-rooms-error" role="alert">{floorErrorById[candidate.floor_id]}</p>
        ) : null}
      </GlassModal>
    );
  };

  // ── Header and page ──────────────────────────────────────────────────────

  const handleRoomTitlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const target = event.target as Element | null;
    if (
      !scroller ||
      event.pointerType !== 'mouse' ||
      target?.closest('button, a, input, textarea, select, [role="button"]') ||
      (event.pointerType === 'mouse' && event.button !== 0) ||
      scroller.scrollWidth <= scroller.clientWidth + 1
    ) {
      return;
    }
    roomTitleDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      scrollLeft: scroller.scrollLeft,
      didMove: false,
    };
    roomTitleSuppressClickRef.current = false;
    if (!scroller.hasPointerCapture(event.pointerId)) {
      scroller.setPointerCapture(event.pointerId);
    }
  };

  const handleRoomTitlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const dragState = roomTitleDragRef.current;
    if (!scroller || !dragState || dragState.pointerId !== event.pointerId) {
      return;
    }
    const dragOffset = event.clientX - dragState.startX;
    if (!dragState.didMove && Math.abs(dragOffset) < ROOM_TITLE_DRAG_THRESHOLD_PX) {
      return;
    }
    dragState.didMove = true;
    event.preventDefault();
    scroller.scrollLeft = dragState.scrollLeft - dragOffset;
    updateRoomTitleScrollEdges();
  };

  const handleRoomTitlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const dragState = roomTitleDragRef.current;
    if (!scroller || !dragState || dragState.pointerId !== event.pointerId) {
      return;
    }
    roomTitleDragRef.current = null;
    roomTitleSuppressClickRef.current = dragState.didMove;
    if (scroller.hasPointerCapture(event.pointerId)) {
      scroller.releasePointerCapture(event.pointerId);
    }
    if (dragState.didMove) {
      window.setTimeout(() => {
        roomTitleSuppressClickRef.current = false;
      }, 0);
    }
  };

  const handleRoomTitleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!roomTitleSuppressClickRef.current) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    roomTitleSuppressClickRef.current = false;
  };

  const isWideRoomsGrid = roomsGridBreakpoint === 'xl' || roomsGridBreakpoint === '2xl';
  // The first column, which the panels above may have emptied.
  const hasComfortColumn = roomPanelsInColumn || ['clima', 'accessories'].some(isSectionWorthShowing);
  const hasRoomPanelsRow = hasRoomPanels && !roomPanelsInColumn;
  const roomsGridStyle = React.useMemo(
    () => getRoomsGridStructure(isWideRoomsGrid, hasRoomPanelsRow, hasComfortColumn),
    [hasComfortColumn, hasRoomPanelsRow, isWideRoomsGrid],
  );
  const roomsGridColumnStyle = (area: 'col_a' | 'col_b' | 'col_c'): React.CSSProperties => ({
    gridArea: area,
    display: 'flex',
    flexDirection: 'column',
    gap: `${ROOMS_GRID_GAP_PX}px`,
    minWidth: 0,
  });

  const roomCameraViewerItems = React.useMemo(
    () => visibleActiveBuckets.cameras.map((entityId) => {
      const liveEntity = haStates[entityId];
      const widget = buildRoomTileWidget(entityId, 'camera', getEntityFriendlyName(entityId, liveEntity));
      const model = buildCameraCardModel(widget, liveEntity, t);
      return {
        entityId,
        name: model.title,
        statusLabel: model.statusLabel,
        subtitle: model.subtitle,
        streamUrl: model.streamUrl,
        snapshotUrl: model.imageUrl,
        isOffline: !model.isAvailable,
        supportsPtz: cameraPtzEntityIds.includes(entityId),
      };
    }),
    [cameraPtzEntityIds, haStates, t, visibleActiveBuckets.cameras],
  );

  /**
   * The property sheet: pick a home, name it, and move a floor that was grouped
   * wrongly. Everything here writes to Casa UI's own configuration — the floor
   * and area registries are read and never touched.
   */
  const renderPropertySheet = () => {
    const destinationOptions: GlassDropdownOption[] = [
      ...roomProperties.map((property) => ({ id: property.id, name: propertyLabel(property) })),
      { id: NEW_PROPERTY_OPTION_ID, name: rt('newProperty') },
    ];
    const canEditGrouping = canManageRooms && propertySaveState !== 'saving';

    return (
      <GlassBottomSheet
        isOpen={isPropertyLayerOpen}
        onClose={() => setIsPropertyLayerOpen(false)}
        title={rt('chooseProperty')}
        description={rt('propertiesDescription')}
        showCloseButton
        zIndex={300}
        footer={
          <div className="flex w-full flex-col gap-2">
            {propertySaveState === 'error' ? (
              <p className="text-xs leading-relaxed text-rose-300">{rt('propertySaveFailed')}</p>
            ) : null}
            {propertySaveState === 'readonly' ? (
              <p className="text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
                {rt('propertyReadOnly')}
              </p>
            ) : null}
            {isGroupingCustomised && canEditGrouping ? (
              <button
                type="button"
                className={ROOM_MODAL_SECONDARY_BUTTON_CLASS}
                onClick={() => {
                  setPropertyNameDrafts({});
                  void resetPropertyGrouping();
                }}
              >
                {rt('resetPropertyGrouping')}
              </button>
            ) : null}
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          {roomProperties.map((property) => {
            const isActiveProperty = property.id === selectedProperty?.id;
            const label = propertyLabel(property);
            const floorCount = property.floorIds.length;
            const roomCount = property.areaIds.length;
            const storedName = propertyOverrides.names[property.id] ?? '';
            const nameDraft = propertyNameDrafts[property.id] ?? storedName;
            return (
              <section
                key={property.id}
                className={cn(
                  'rounded-xl border border-[color:var(--ui-border)] p-3.5 transition-all',
                  isActiveProperty && 'bg-[color:var(--ui-fill-tertiary)]',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
                    <Building2 className="h-4 w-4" />
                  </span>
                  <input
                    className={cn(ROOM_MODAL_INPUT_CLASS, 'min-w-0 flex-1')}
                    value={nameDraft}
                    placeholder={property.derivedName ?? rt('propertyUnnamed')}
                    aria-label={rt('propertyName')}
                    disabled={!canEditGrouping}
                    onChange={(event) =>
                      setPropertyNameDrafts((current) => ({
                        ...current,
                        [property.id]: event.target.value,
                      }))
                    }
                    onBlur={() => {
                      if (nameDraft.trim() === storedName.trim()) {
                        return;
                      }
                      void renameProperty(property.id, nameDraft);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        event.currentTarget.blur();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={cn(
                      ROOM_MODAL_SECONDARY_BUTTON_CLASS,
                      'shrink-0 px-4',
                      isActiveProperty && 'opacity-60',
                    )}
                    disabled={isActiveProperty}
                    onClick={() => {
                      selectProperty(property.id);
                      setIsPropertyLayerOpen(false);
                    }}
                    aria-label={rt('switchToProperty', { property: label })}
                  >
                    {isActiveProperty ? <Check size={14} /> : rt('view')}
                  </button>
                </div>

                <p className="mt-2 text-xs font-medium text-[color:var(--ui-text-tertiary)]">
                  {rt(floorCount === 1 ? 'propertyFloorCountOne' : 'propertyFloorCountMany', {
                    count: floorCount,
                  })}
                  {' · '}
                  {roomCount === 0
                    ? rt('propertyNoRooms')
                    : rt(roomCount === 1 ? 'propertyRoomCountOne' : 'propertyRoomCountMany', {
                        count: roomCount,
                      })}
                </p>

                {property.needsName ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
                    {rt('propertyNameGuessed')}
                  </p>
                ) : null}

                <p className="mt-3 text-[11px] uppercase tracking-[0.2em] text-[color:var(--ui-text-tertiary)]">
                  {rt('propertyFloors')}
                </p>
                <ul className="mt-2 flex flex-col gap-2">
                  {property.floorIds.map((floorId) => {
                    const floor = floorById.get(floorId);
                    if (!floor) {
                      return null;
                    }
                    return (
                      <li key={floorId} className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-[color:var(--ui-text-primary)]">
                          {floor.name}
                        </span>
                        <div className="w-40 shrink-0">
                          <GlassDropdown
                            size="compact"
                            portalZIndex={420}
                            ariaLabel={rt('moveFloorToProperty', { floor: floor.name })}
                            options={destinationOptions}
                            selected={{ id: property.id, name: label }}
                            disabled={!canEditGrouping}
                            onChange={(option) => {
                              if (option.id === NEW_PROPERTY_OPTION_ID) {
                                void moveFloorToNewProperty(floorId);
                                return;
                              }
                              if (option.id === property.id) {
                                return;
                              }
                              void assignFloorToProperty(floorId, option.id);
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </GlassBottomSheet>
    );
  };

  const isRoomsInitialLoading =
    isLoading || (haConnected && Boolean(onCallApi) && (!hasLoadedRegistryMetadata || !hasLoadedFloorMetadata));

  if (isRoomsInitialLoading) {
    return (
      <div className="rooms-dashboard dashboard-page-scroll" aria-busy="true">
        <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] items-center justify-center">
          <GlassLoader
            size="lg"
            label={rt('loadingRooms')}
            description={rt('syncingRooms')}
          />
        </div>
      </div>
    );
  }

  if (roomTabs.length === 0) {
    return (
      <div className="rooms-dashboard dashboard-page-scroll">
        <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] items-center justify-center px-4">
          <section className="dashboard-content-surface flex w-full max-w-xl flex-col items-center rounded-xl px-6 py-10 text-center sm:px-10 sm:py-12">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
              <House size={24} />
            </span>
            <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[color:var(--ui-text-primary)]">
                {rt('noRooms')}
            </h1>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
                {rt('noRoomsDescription')}
            </p>
            <p className="mt-5 text-xs font-medium text-[color:var(--ui-text-tertiary)]">
              {rt('noRoomsHint')}
            </p>
          </section>
        </div>
      </div>
    );
  }

  const header = (
    <header
      data-testid="rooms-page-header"
      className="rooms-page-header w-full"
      style={isMobileRoomsGrid ? undefined : { gridArea: 'header' }}
    >
      <div className="rooms-page-header-surface">
        {/*
          The property switch sits above the floor selector because a property
          contains floors, not the other way round. It renders only when more
          than one property was detected, so a single-home installation sees no
          extra control and no extra header height.
        */}
        {hasMultipleProperties ? (
          <div className="mb-2 flex min-w-0 items-center gap-2">
            <nav
              aria-label={rt('selectProperty')}
              className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain hide-scrollbar"
            >
              {roomProperties.map((property) => {
                const isActiveProperty = property.id === selectedProperty?.id;
                const label = propertyLabel(property);
                return (
                  <button
                    key={property.id}
                    type="button"
                    onClick={() => selectProperty(property.id)}
                    aria-pressed={isActiveProperty}
                    aria-label={rt('switchToProperty', { property: label })}
                    title={label}
                    className={cn(
                      'ui-control touch-target-44 inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold tracking-tight transition-all active:scale-95',
                      isActiveProperty
                        ? 'text-[color:var(--ui-text-primary)]'
                        : 'text-[color:var(--ui-text-tertiary)] opacity-60',
                    )}
                  >
                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[11rem] truncate">{label}</span>
                  </button>
                );
              })}
            </nav>
            {canManageRooms ? (
              <button
                type="button"
                onClick={() => setIsPropertyLayerOpen(true)}
                className="ui-control touch-target-44 inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 transition-all active:scale-95"
                aria-label={rt('manageProperties')}
                title={rt('manageProperties')}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-w-0 items-center gap-3">
          {isMobileRoomsGrid ? (
            // A phone: the room's name in large and the rooms on either side,
            // instead of a row of chips to scroll and hit with a thumb.
            <RoomSwitcher
              rooms={roomTabs}
              activeId={activeRoomTab?.id ?? null}
              onSelect={setActiveRoomId}
              floor={{ label: currentFloorLabel, onOpen: () => setIsFloorLayerOpen(true) }}
            />
          ) : (
          <div
            ref={roomTitleScrollerRef}
            onPointerDown={handleRoomTitlePointerDown}
            onPointerMove={handleRoomTitlePointerMove}
            onPointerUp={handleRoomTitlePointerEnd}
            onPointerCancel={handleRoomTitlePointerEnd}
            onClickCapture={handleRoomTitleClickCapture}
            onScroll={updateRoomTitleScrollEdges}
            data-testid="rooms-title-scroller"
            style={roomTitleMaskStyle}
            className="flex min-w-0 flex-1 cursor-default touch-auto select-none items-center overflow-x-auto overscroll-x-contain pr-4 hide-scrollbar"
          >
            <nav aria-label={rt('selectRoom')} className="flex min-w-max items-center gap-1.5">
              {roomTabs.map((tab) => (
                <RoomsTopTab
                  key={tab.id}
                  tab={tab}
                  isActive={tab.id === activeRoomTab?.id}
                  onClick={() => setActiveRoomId(tab.id)}
                />
              ))}
            </nav>
          </div>
          )}
          {/* On a phone the floors are chosen from the room list. */}
          {isMobileRoomsGrid ? null : (
          <button
            type="button"
            onClick={() => setIsFloorLayerOpen(true)}
            className={cn(
              // `mr-1` pulls the control off the rounded screen corner on
              // phones, where the page gutter alone leaves it hard to reach.
              'ui-control touch-target-44 mr-1 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 text-xs font-semibold tracking-tight transition-all active:scale-95 sm:mr-0 sm:w-auto sm:gap-1 sm:px-4',
            )}
            aria-label={rt('openFloors', { floor: currentFloorLabel })}
            aria-haspopup="dialog"
            title={currentFloorLabel}
          >
            <CurrentFloorIcon className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
            <span className="hidden max-w-[12rem] truncate sm:inline lg:max-w-none">{currentFloorLabel}</span>
            <ChevronDown className="hidden h-3 w-3 text-[color:var(--ui-text-tertiary)] sm:block" />
          </button>
          )}
          {/* Activity, one tap away on phones. */}
          <PageActivityButton className="mr-1" />
        </div>
        <h1
          className={cn('rooms-page-title dashboard-page-title mt-4 truncate', isMobileRoomsGrid && 'sr-only')}
          aria-live="polite"
          title={activeRoomTitle}
        >
          {activeRoomTitle}
        </h1>
        <p className="mt-0.5 pl-1 text-xs font-medium text-[color:var(--ui-text-secondary)] sm:pl-0">
          {roomAmbientSubtitle}
        </p>
        {roomStatusChips.length > 0 ? (
          <div className="cx-chip-row mt-3">
            {roomStatusChips.map((chip) => (
              <StatusChip key={chip.id} icon={chip.icon} value={chip.value} label={chip.label} />
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );

  const renderWideColumn = (area: 'col_a' | 'col_b' | 'col_c', sectionIds: string[], lead?: React.ReactNode) => (
    <div className="rooms-grid-column" style={roomsGridColumnStyle(area)}>
      {lead}
      {sectionIds.filter(isSectionWorthShowing).map(renderSectionById)}
    </div>
  );

  const mobileSections = mobileSectionOrder.filter(isSectionWorthShowing);

  // What the room measures and its appliances, right under the header.
  const roomPanels = hasRoomPanels ? (
    <RoomDevicePanels
      entityIds={roomPanelEntityIds}
      appliances={roomActionAppliances}
      ambient={roomAmbientSensors}
      states={haStates}
      nameOf={(entityId) => getEntityFriendlyName(entityId, haStates[entityId])}
      onOpen={onOpenEntity}
      disabled={isEditMode || !haConnected}
    />
  ) : null;

  return (
    <div className="rooms-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide min-w-0 max-w-full">
        {isMobileRoomsGrid ? (
          <main className="relative z-10 flex min-w-0 max-w-full flex-col gap-4">
            {header}
            {roomPanels}
            {mobileSections.filter(hasSectionContent).map(renderSectionById)}
            {mobileSections.filter((sectionId) => !hasSectionContent(sectionId)).map(renderSectionById)}
          </main>
        ) : (
          <main className="relative z-10 min-w-0 max-w-full" style={roomsGridStyle}>
            {header}
            {roomPanels && hasRoomPanelsRow ? <div style={{ gridArea: 'panels', minWidth: 0 }}>{roomPanels}</div> : null}
            {hasComfortColumn
              ? renderWideColumn('col_a', ['clima', 'accessories'], roomPanelsInColumn ? roomPanels : null)
              : null}
            {renderWideColumn('col_b', ['sensors', 'lights', 'switches'])}
            {renderWideColumn('col_c', ['security', 'media'])}
          </main>
        )}
      </div>
      {renderSectionEditor()}
      {renderPropertySheet()}
      {renderFloorSheet()}
      {renderRoomManager()}
      {renderRoomDeleteDialog()}
      {renderFloorDeleteDialog()}

      <CameraViewer
        isOpen={Boolean(activeCameraViewerEntityId)}
        cameras={roomCameraViewerItems}
        activeEntityId={activeCameraViewerEntityId}
        onActiveEntityChange={setActiveCameraViewerEntityId}
        onClose={() => setActiveCameraViewerEntityId(null)}
        commandsEnabled={haConnected && !isEditMode}
        onPtzMove={onCameraPtzMove}
        onPtzStop={onCameraPtzStop}
      />
    </div>
  );
}

export default RoomsDashboard;
