// The organizer's rooms tab: each room's name and floor, editable, and rooms
// added here, which can be removed again before saving.
import { DoorOpen, Plus, Trash2 } from 'lucide-react';
import { GlassDropdown, type GlassDropdownOption } from '../../../ui/GlassDropdown';
import { SetupSecondaryButton } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import type { RoomDraft } from '../organizerModel';

export function RoomsStep({
  rooms,
  floorOptions,
  onAdd,
  onUpdate,
  onRemove,
}: {
  rooms: RoomDraft[];
  floorOptions: GlassDropdownOption[];
  onAdd: () => void;
  onUpdate: (roomKey: string, patch: Partial<RoomDraft>) => void;
  onRemove: (roomKey: string) => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <div className="mt-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div><h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{ot('common.rooms')}</h2><p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">{ot('organizer.roomsDescription')}</p></div>
        <SetupSecondaryButton onClick={onAdd} className="!min-h-10 !px-3"><Plus size={15} /> {ot('common.add')}</SetupSecondaryButton>
      </div>
      <div className="glass-scrollbar max-h-[21rem] space-y-2 overflow-y-auto pr-1">
        {rooms.map((room) => (
          <div key={room.key} className="onboarding-card grid gap-2 p-3 sm:grid-cols-[2rem_1fr_12rem_auto] sm:items-center">
            <span className="onboarding-choice-icon !h-8 !w-8 !rounded-[0.7rem]"><DoorOpen size={15} /></span>
            <input aria-label={ot('organizer.roomName', { name: room.originalName || ot('organizer.newRoom') })} value={room.name} onChange={(event) => onUpdate(room.key, { name: event.target.value })} className="onboarding-input-shell h-10 min-w-0 px-3 text-sm text-[color:var(--ui-text-primary)] outline-none" />
            <GlassDropdown options={floorOptions} selected={floorOptions.find((option) => option.id === room.floorKey) ?? floorOptions[0] ?? null} onChange={(option) => onUpdate(room.key, { floorKey: option.id })} ariaLabel={ot('organizer.roomFloor', { name: room.name })} size="compact" />
            {room.isNew ? <button type="button" onClick={() => onRemove(room.key)} className="ui-icon-button h-9 w-9" aria-label={ot('common.remove', { name: room.name })}><Trash2 size={14} /></button> : <span className="hidden h-9 w-9 sm:block" />}
          </div>
        ))}
      </div>
    </div>
  );
}
