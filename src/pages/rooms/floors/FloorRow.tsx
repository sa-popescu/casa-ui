// One floor in the floor sheet: the option that shows it, with its level,
// aliases and room count, and for a user who manages rooms the pencil that
// turns the row into its form, where it can also move up, down or be deleted.
import { ArrowDown, ArrowUp, Check, Pencil, Trash2 } from 'lucide-react';
import { getFloorIcon } from '../../../compact/rooms/floorIcon';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { HaFloorEntry } from '../haRegistryModel';
import { buildFloorDraft } from '../roomFormsModel';
import { FloorForm } from './FloorForm';
import type { FloorManager } from './useFloorManager';

export function FloorRow({
  floor,
  index,
  floorCount,
  isSelected,
  roomCount,
  floors,
  canManageRooms,
}: {
  floor: HaFloorEntry;
  // Its place among the floors the sheet lists, which bounds the moves.
  index: number;
  floorCount: number;
  isSelected: boolean;
  roomCount: number;
  floors: FloorManager;
  canManageRooms: boolean;
}) {
  const rt = useRoomsTranslations();
  const isEditingFloor = floors.editingFloorId === floor.floor_id;
  const floorAction = floors.floorActionById[floor.floor_id];
  const floorError = floors.floorErrorById[floor.floor_id];
  const FloorIcon = getFloorIcon(floor);
  const details = [
    typeof floor.level === 'number' ? rt('floorLevelValue', { level: floor.level }) : null,
    floor.aliases && floor.aliases.length > 0 ? floor.aliases.join(', ') : null,
    `${roomCount} ${rt(roomCount === 1 ? 'roomOne' : 'roomMany')}`,
  ].filter(Boolean).join(' · ');

  return (
    <li className="cx-rooms-floor-row">
      {isEditingFloor ? (
        <FloorForm
          draft={floors.floorDraftById[floor.floor_id] ?? buildFloorDraft(floor)}
          onChange={(next) => floors.setFloorDraftById((current) => ({ ...current, [floor.floor_id]: next }))}
          onSubmit={() => void floors.saveHaFloor(floor.floor_id)}
          onCancel={() => floors.setEditingFloorId(null)}
          busy={floorAction === 'saving'}
          submitLabel={rt('save')}
          error={floorError}
          title={rt('editFloor')}
          extraActions={
            <div className="cx-rooms-toolbar">
              <button
                type="button"
                className="cx-rooms-icon-button"
                onClick={() => void floors.reorderHaFloor(floor.floor_id, -1)}
                disabled={index === 0 || Boolean(floorAction)}
                aria-label={rt('moveFloorUp')}
                title={rt('moveFloorUp')}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="cx-rooms-icon-button"
                onClick={() => void floors.reorderHaFloor(floor.floor_id, 1)}
                disabled={index === floorCount - 1 || Boolean(floorAction)}
                aria-label={rt('moveFloorDown')}
                title={rt('moveFloorDown')}
              >
                <ArrowDown size={16} aria-hidden="true" />
              </button>
              <span className="flex-1" />
              <button
                type="button"
                className="cx-rooms-danger-button"
                onClick={() => floors.setFloorDeleteCandidate(floor)}
                disabled={Boolean(floorAction)}
              >
                <Trash2 size={16} aria-hidden="true" />
                {rt('deleteFloor')}
              </button>
            </div>
          }
        />
      ) : (
        <>
          <button
            type="button"
            className="cx-rooms-floor-option"
            aria-pressed={isSelected}
            onClick={() => floors.chooseFloor(floor.floor_id)}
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
              onClick={() => floors.startEditFloor(floor)}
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
}
