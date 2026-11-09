// The row of properties at the top of the header, for a Home Assistant that
// manages more than one home, with the pencil that opens the property sheet.
import { Building2, Pencil } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomProperty } from '../../../services/roomProperties';
import { cn } from '../../../utils/cn';

export function PropertySwitch({
  properties,
  selectedPropertyId,
  propertyLabel,
  onSelect,
  onManage,
}: {
  properties: RoomProperty[];
  selectedPropertyId: string | undefined;
  propertyLabel: (property: RoomProperty) => string;
  onSelect: (propertyId: string) => void;
  // Offered to a user who manages rooms.
  onManage?: () => void;
}) {
  const rt = useRoomsTranslations();
  return (
    <div className="mb-2 flex min-w-0 items-center gap-2">
      <nav
        aria-label={rt('selectProperty')}
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain hide-scrollbar"
      >
        {properties.map((property) => {
          const isActiveProperty = property.id === selectedPropertyId;
          const label = propertyLabel(property);
          return (
            <button
              key={property.id}
              type="button"
              onClick={() => onSelect(property.id)}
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
      {onManage ? (
        <button
          type="button"
          onClick={onManage}
          className="ui-control touch-target-44 inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 transition-all active:scale-95"
          aria-label={rt('manageProperties')}
          title={rt('manageProperties')}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}
