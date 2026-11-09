// The choices of the "move this floor" dropdown in the property sheet: every
// property, then a new one.
import type { GlassDropdownOption } from '../../../components/ui/GlassDropdown';
import type { RoomProperty } from '../../../services/roomProperties';

/** Sentinel option in the "move this floor" dropdown; never a property id. */
export const NEW_PROPERTY_OPTION_ID = '__new_property__';

export function buildPropertyDestinationOptions(
  properties: RoomProperty[],
  propertyLabel: (property: RoomProperty) => string,
  newPropertyLabel: string,
): GlassDropdownOption[] {
  return [
    ...properties.map((property) => ({ id: property.id, name: propertyLabel(property) })),
    { id: NEW_PROPERTY_OPTION_ID, name: newPropertyLabel },
  ];
}
