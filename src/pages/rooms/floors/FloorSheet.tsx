// The sheet the floor button opens: "all floors" and each floor of the
// property shown, and for a user who manages rooms the way to add a floor or
// to the room manager.
import { Check, House, Layers, Plus } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { countAllFloorsRooms } from '../roomTabsModel';
import type { RoomCatalog } from '../useRoomCatalog';
import type { RoomPropertyScope } from '../useRoomPropertyScope';
import { FloorForm } from './FloorForm';
import { FloorRow } from './FloorRow';
import type { FloorManager } from './useFloorManager';

export function FloorSheet({
  floors,
  catalog,
  scope,
  selectedFloorId,
  canManageRooms,
  onOpenManager,
}: {
  floors: FloorManager;
  catalog: RoomCatalog;
  scope: RoomPropertyScope;
  selectedFloorId: string;
  canManageRooms: boolean;
  onOpenManager: () => void;
}) {
  const rt = useRoomsTranslations();
  const { isAddingFloor, isCreatingFloor } = floors;
  // `propertyFloors` are the floors of the property shown, in Home Assistant's order.
  const { propertyFloors, hasMultipleProperties } = scope;
  const allFloorsRoomCount = countAllFloorsRooms({
    allRoomTabs: catalog.allRoomTabs,
    areaById: catalog.areaById,
    hasMultipleProperties,
    propertyFloorIds: scope.propertyFloorIds,
  });
  // The sheet names the property it lists only when there are several.
  const propertyName = hasMultipleProperties ? scope.propertyLabel(scope.selectedProperty) : undefined;
  return (
    <DetailSheet
      open={floors.isFloorLayerOpen}
      onClose={() => floors.setIsFloorLayerOpen(false)}
      title={rt('chooseFloor')}
      subtitle={propertyName}
      icon={Layers}
      closeLabel={rt('close')}
    >
      <ul className="cx-rooms-list" aria-label={rt('floors')}>
        <li className="cx-rooms-floor-row">
          <button
            type="button"
            className="cx-rooms-floor-option"
            aria-pressed={selectedFloorId === 'all'}
            onClick={() => floors.chooseFloor('all')}
          >
            <span className="cx-rooms-floor-option__icon" aria-hidden="true">
              <Layers size={18} />
            </span>
            <span className="cx-rooms-row__text">
              <span className="cx-rooms-row__name">
                {hasMultipleProperties
                  ? rt('allFloorsInProperty', { property: scope.propertyLabel(scope.selectedProperty) })
                  : rt('allFloors')}
              </span>
              <span className="cx-rooms-row__meta">
                {`${allFloorsRoomCount} ${rt(allFloorsRoomCount === 1 ? 'roomOne' : 'roomMany')}`}
              </span>
            </span>
            {selectedFloorId === 'all' ? <Check size={18} aria-hidden="true" className="cx-rooms-floor-option__current" /> : null}
          </button>
        </li>
        {propertyFloors.map((floor, index) => (
          <FloorRow
            key={floor.floor_id}
            floor={floor}
            index={index}
            floorCount={propertyFloors.length}
            isSelected={selectedFloorId === floor.floor_id}
            roomCount={catalog.roomCountByFloorId[floor.floor_id] ?? 0}
            floors={floors}
            canManageRooms={canManageRooms}
          />
        ))}
      </ul>
      {canManageRooms ? (
        isAddingFloor ? (
          <FloorForm
            draft={floors.newFloorDraft}
            onChange={(next) => {
              floors.setNewFloorDraft(next);
              floors.setFloorCreateError(null);
            }}
            onSubmit={() => void floors.createHaFloor()}
            onCancel={floors.resetFloorCreateForm}
            busy={isCreatingFloor}
            submitLabel={isCreatingFloor ? rt('creating') : rt('create')}
            error={floors.floorCreateError}
            title={rt('newFloor')}
          />
        ) : (
          <div className="cx-rooms-actions">
            <button type="button" className="cx-header-button" onClick={() => floors.setIsAddingFloor(true)}>
              <Plus size={16} aria-hidden="true" />
              {rt('addFloor')}
            </button>
            <button
              type="button"
              className="cx-header-button"
              onClick={() => {
                floors.setIsFloorLayerOpen(false);
                onOpenManager();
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
}
