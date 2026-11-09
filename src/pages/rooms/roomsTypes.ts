// The shapes the Rooms page passes between its models, hooks and components:
// what the board hands the page, the rooms it lists, and the devices of a room
// sorted by kind. The page re-exports the public ones.
import type { CameraPtzDirection } from '../../components/camera/CameraPtzJoystick';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';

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

export type HiddenRoomEntitiesByRoom = Record<string, string[]>;

export type RoomsRegistryState = { loaded: boolean; payload: unknown };

export type RoomsRegistries = {
  entity: RoomsRegistryState;
  device: RoomsRegistryState;
  floor: RoomsRegistryState;
};

// The page calls Home Assistant's WebSocket API through the host.
export type RoomsCallApi = (
  message: Record<string, unknown>,
  // `throwOnError` is what the shared app configuration document needs to
  // tell a rejected write apart from an empty one.
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown | null>;

export type RoomsDashboardProps = {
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
  onCallApi?: RoomsCallApi;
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
