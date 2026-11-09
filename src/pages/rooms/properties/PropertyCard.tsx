// One property in the property sheet: its name (saved when the field loses
// focus), the button that shows it, how many floors and rooms it has, and each
// floor with the dropdown that moves it to another property.
import { Building2, Check } from 'lucide-react';
import GlassDropdown, { type GlassDropdownOption } from '../../../components/ui/GlassDropdown';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomProperty } from '../../../services/roomProperties';
import { cn } from '../../../utils/cn';
import type { HaFloorEntry } from '../haRegistryModel';
import { ROOM_MODAL_INPUT_CLASS, ROOM_MODAL_SECONDARY_BUTTON_CLASS } from '../roomFormClasses';
import type { RoomPropertyScope } from '../useRoomPropertyScope';
import { NEW_PROPERTY_OPTION_ID } from './propertyDestinationModel';
import type { PropertySheetState } from './usePropertySheet';

export function PropertyCard({
  property,
  scope,
  sheet,
  canEditGrouping,
  destinationOptions,
  floorById,
}: {
  property: RoomProperty;
  scope: RoomPropertyScope;
  sheet: PropertySheetState;
  canEditGrouping: boolean;
  destinationOptions: GlassDropdownOption[];
  floorById: Map<string, HaFloorEntry>;
}) {
  const rt = useRoomsTranslations();
  const isActiveProperty = property.id === scope.selectedProperty?.id;
  const label = scope.propertyLabel(property);
  const floorCount = property.floorIds.length;
  const roomCount = property.areaIds.length;
  const storedName = scope.propertyOverrides.names[property.id] ?? '';
  const nameDraft = sheet.nameDrafts[property.id] ?? storedName;
  return (
    <section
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
            sheet.setNameDrafts((current) => ({
              ...current,
              [property.id]: event.target.value,
            }))
          }
          onBlur={() => {
            if (nameDraft.trim() === storedName.trim()) {
              return;
            }
            void scope.renameProperty(property.id, nameDraft);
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
            scope.selectProperty(property.id);
            sheet.setIsOpen(false);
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
                      void scope.moveFloorToNewProperty(floorId);
                      return;
                    }
                    if (option.id === property.id) {
                      return;
                    }
                    void scope.assignFloorToProperty(floorId, option.id);
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
