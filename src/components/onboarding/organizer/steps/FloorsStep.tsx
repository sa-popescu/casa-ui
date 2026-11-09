// The organizer's floors tab: each floor's name and level, editable, and
// floors added here, which can be removed again before saving.
import { Building2, Plus, Trash2 } from 'lucide-react';
import { SetupSecondaryButton } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import type { FloorDraft } from '../organizerModel';

export function FloorsStep({
  floors,
  onAdd,
  onUpdate,
  onRemove,
}: {
  floors: FloorDraft[];
  onAdd: () => void;
  onUpdate: (floorKey: string, patch: Partial<FloorDraft>) => void;
  onRemove: (floorKey: string) => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <div className="mt-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div><h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{ot('common.floors')}</h2><p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">{ot('organizer.floorsDescription')}</p></div>
        <SetupSecondaryButton onClick={onAdd} className="!min-h-10 !px-3"><Plus size={15} /> {ot('common.add')}</SetupSecondaryButton>
      </div>
      <div className="glass-scrollbar max-h-[21rem] space-y-2 overflow-y-auto pr-1">
        {floors.length === 0 ? <div className="onboarding-card p-5 text-center text-sm text-[color:var(--ui-text-secondary)]">{ot('organizer.noFloors')}</div> : floors.map((floor) => (
          <div key={floor.key} className="onboarding-card grid gap-2 p-3 sm:grid-cols-[2rem_1fr_7rem_auto] sm:items-center">
            <span className="onboarding-choice-icon !h-8 !w-8 !rounded-[0.7rem]"><Building2 size={15} /></span>
            <input aria-label={ot('organizer.floorName', { name: floor.originalName || ot('organizer.newFloor') })} value={floor.name} onChange={(event) => onUpdate(floor.key, { name: event.target.value })} className="onboarding-input-shell h-10 min-w-0 px-3 text-sm text-[color:var(--ui-text-primary)] outline-none" />
            <input aria-label={ot('organizer.floorLevel', { name: floor.name })} value={floor.level} inputMode="numeric" placeholder={ot('organizer.level')} onChange={(event) => onUpdate(floor.key, { level: event.target.value.replace(/[^\d-]/g, '') })} className="onboarding-input-shell h-10 min-w-0 px-3 text-sm text-[color:var(--ui-text-primary)] outline-none" />
            {floor.isNew ? <button type="button" onClick={() => onRemove(floor.key)} className="ui-icon-button h-9 w-9" aria-label={ot('common.remove', { name: floor.name })}><Trash2 size={14} /></button> : <span className="hidden h-9 w-9 sm:block" />}
          </div>
        ))}
      </div>
    </div>
  );
}
