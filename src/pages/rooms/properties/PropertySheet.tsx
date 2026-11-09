/**
 * The property sheet: pick a home, name it, and move a floor that was grouped
 * wrongly. Everything here writes to Casa UI's own configuration — the floor
 * and area registries are read and never touched.
 */
import GlassBottomSheet from '../../../components/ui/GlassBottomSheet';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { HaFloorEntry } from '../haRegistryModel';
import { ROOM_MODAL_SECONDARY_BUTTON_CLASS } from '../roomFormClasses';
import type { RoomPropertyScope } from '../useRoomPropertyScope';
import { PropertyCard } from './PropertyCard';
import { buildPropertyDestinationOptions } from './propertyDestinationModel';
import type { PropertySheetState } from './usePropertySheet';

export function PropertySheet({
  scope,
  sheet,
  canManageRooms,
  floorById,
}: {
  scope: RoomPropertyScope;
  sheet: PropertySheetState;
  canManageRooms: boolean;
  floorById: Map<string, HaFloorEntry>;
}) {
  const rt = useRoomsTranslations();
  const { roomProperties, propertySaveState } = scope;
  const destinationOptions = buildPropertyDestinationOptions(roomProperties, scope.propertyLabel, rt('newProperty'));
  const canEditGrouping = canManageRooms && propertySaveState !== 'saving';

  return (
    <GlassBottomSheet
      isOpen={sheet.isOpen}
      onClose={() => sheet.setIsOpen(false)}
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
          {scope.isGroupingCustomised && canEditGrouping ? (
            <button
              type="button"
              className={ROOM_MODAL_SECONDARY_BUTTON_CLASS}
              onClick={() => {
                sheet.setNameDrafts({});
                void scope.resetPropertyGrouping();
              }}
            >
              {rt('resetPropertyGrouping')}
            </button>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {roomProperties.map((property) => (
          <PropertyCard
            key={property.id}
            property={property}
            scope={scope}
            sheet={sheet}
            canEditGrouping={canEditGrouping}
            destinationOptions={destinationOptions}
            floorById={floorById}
          />
        ))}
      </div>
    </GlassBottomSheet>
  );
}
