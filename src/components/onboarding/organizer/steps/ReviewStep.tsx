// The organizer's review tab: how many floors, rooms and entities changed,
// what confirming will do, and the save's progress while it runs.
import { Building2, Check, DoorOpen, Layers3, ListTree } from 'lucide-react';
import { SetupNotice } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import type { OrganizerChanges } from '../organizerModel';

export function ReviewStep({
  changes,
  saving,
  saveProgress,
}: {
  changes: OrganizerChanges;
  saving: boolean;
  saveProgress: number;
}) {
  const ot = useOnboardingTranslator();
  const { changedFloors, changedRooms, changedEntities, totalChanges } = changes;
  return (
    <div className="mt-5">
      <div className="grid grid-cols-3 gap-2">
        {[[ot('common.floors'), changedFloors.length, Building2], [ot('common.rooms'), changedRooms.length, DoorOpen], [ot('common.entities'), changedEntities.length, ListTree]].map(([label, count, Icon]) => {
          const SummaryIcon = Icon as typeof Building2;
          return <div key={String(label)} className="onboarding-card min-w-0 p-3 text-center"><SummaryIcon size={17} className="mx-auto text-[color:rgb(var(--ui-accent-rgb))]" /><div className="mt-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{String(count)}</div><div className="truncate text-[10px] text-[color:var(--ui-text-secondary)]">{String(label)}</div></div>;
        })}
      </div>
      <div className="mt-4"><SetupNotice icon={totalChanges > 0 ? <Layers3 size={16} /> : <Check size={16} />} title={totalChanges > 0 ? ot('organizer.changesReady', { count: totalChanges }) : ot('organizer.noChanges')}>
        {totalChanges > 0 ? ot('organizer.changesDescription') : ot('organizer.noChangesDescription')}
      </SetupNotice></div>
      {saving ? <div className="mt-4"><div className="h-2 overflow-hidden rounded-full bg-[color:var(--ui-surface-glass-soft)]"><span className="block h-full rounded-full bg-[linear-gradient(90deg,rgb(var(--ui-accent-rgb)),rgb(var(--ui-accent-secondary-rgb)))] transition-[width] duration-300" style={{ width: `${saveProgress}%` }} /></div><div className="mt-2 text-right text-[10px] text-[color:var(--ui-text-secondary)]">{saveProgress}%</div></div> : null}
    </div>
  );
}
