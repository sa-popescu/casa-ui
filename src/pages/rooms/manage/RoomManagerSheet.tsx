// The sheet that manages rooms: the room form, the way to the property sheet,
// and the list of every room.
import { Building2, House } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomCatalog } from '../useRoomCatalog';
import { AreaSensorDatalists } from './AreaSensorDatalists';
import { ExistingRoomsList } from './ExistingRoomsList';
import { RoomForm } from './RoomForm';
import type { RoomManager } from './useRoomManager';

export function RoomManagerSheet({
  manager,
  catalog,
  canManageRooms,
  isLoadingAreaMetadata,
  canDeleteHaAreas,
  onOpenProperties,
}: {
  manager: RoomManager;
  catalog: RoomCatalog;
  canManageRooms: boolean;
  isLoadingAreaMetadata: boolean;
  canDeleteHaAreas: boolean;
  onOpenProperties: () => void;
}) {
  const rt = useRoomsTranslations();
  const floors = catalog.effectiveHaFloors;
  return (
    <DetailSheet
      open={manager.isManageOpen && canManageRooms}
      onClose={() => manager.setIsManageOpen(false)}
      title={rt('manageRooms')}
      icon={House}
      closeLabel={rt('close')}
    >
      <RoomForm manager={manager} floors={floors} isLoadingAreaMetadata={isLoadingAreaMetadata} />

      {manager.canUseHaAreaForm ? (
        <AreaSensorDatalists
          temperatureOptions={manager.temperatureEntityOptions}
          humidityOptions={manager.humidityEntityOptions}
        />
      ) : null}

      {/*
        The header switch only appears for a home that already has more than
        one property. This is the way in for a home whose floor names give the
        derivation nothing to work with, so a wrong grouping stays correctable
        without a new control on the page.
      */}
      {floors.length > 0 ? (
        <button type="button" className="cx-header-button" onClick={onOpenProperties}>
          <Building2 size={16} aria-hidden="true" />
          {rt('manageProperties')}
        </button>
      ) : null}

      {/* Every room, whatever the floor shown. */}
      <ExistingRoomsList
        manager={manager}
        roomTabs={catalog.allRoomTabs}
        areas={catalog.effectiveHaAreas}
        canDeleteHaAreas={canDeleteHaAreas}
      />
    </DetailSheet>
  );
}
