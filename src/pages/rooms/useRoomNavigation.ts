// Which rooms exist and which one the page shows: the registries as the board
// hands them, Home Assistant's areas and floors with this session's edits, the
// property in view, and the floor and room selected.
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { RoomsCallApi, RoomsRegistries } from './roomsTypes';
import { useRoomCatalog } from './useRoomCatalog';
import { useRoomPropertyScope } from './useRoomPropertyScope';
import { useRoomRegistries } from './useRoomRegistries';
import { useRoomSelection } from './useRoomSelection';

export function useRoomNavigation({
  haConnected,
  haAreas,
  registries,
  canManageRooms,
  onCallApi,
  requestedRoomId,
  rt,
}: {
  haConnected: boolean;
  haAreas: HaArea[];
  registries: RoomsRegistries | undefined;
  canManageRooms: boolean;
  onCallApi: RoomsCallApi | undefined;
  requestedRoomId: string | null;
  rt: RoomsTranslator;
}) {
  const registry = useRoomRegistries({ haConnected, registries });
  const catalog = useRoomCatalog({ haConnected, haAreas, haFloors: registry.haFloors, canManageRooms });
  const scope = useRoomPropertyScope({ catalog, haConnected, canManageRooms, onCallApi, rt });
  const selection = useRoomSelection({ catalog, scope, requestedRoomId, rt });
  return { registry, catalog, scope, selection };
}
