// The organizer's entities tab: a search, then each entity's name and room,
// editable, a page at a time.
import { ListTree, Search } from 'lucide-react';
import { GlassDropdown, type GlassDropdownOption } from '../../../ui/GlassDropdown';
import { SetupSecondaryButton } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import type { EntityDraft } from '../organizerModel';

export function EntitiesStep({
  search,
  onSearchChange,
  filteredEntityCount,
  visibleEntities,
  roomOptions,
  hasMoreEntities,
  onShowMore,
  onUpdate,
}: {
  search: string;
  onSearchChange: (search: string) => void;
  filteredEntityCount: number;
  visibleEntities: EntityDraft[];
  roomOptions: GlassDropdownOption[];
  hasMoreEntities: boolean;
  onShowMore: () => void;
  onUpdate: (entityId: string, patch: Partial<EntityDraft>) => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <div className="mt-5">
      <div className="onboarding-input-shell">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-secondary)]" />
        <input value={search} onChange={(event) => onSearchChange(event.target.value)} className="onboarding-input h-11 pl-10 pr-3 text-sm" placeholder={ot('organizer.search')} aria-label={ot('organizer.searchAria')} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-[color:var(--ui-text-secondary)]"><span>{ot('organizer.entityCount', { count: filteredEntityCount })}</span><span>{ot('organizer.nameAndRoom')}</span></div>
      <div className="glass-scrollbar mt-2 max-h-[22rem] space-y-2 overflow-y-auto pr-1">
        {visibleEntities.map((entity) => (
          <div key={entity.entityId} className="onboarding-card grid gap-2 p-3 sm:grid-cols-[2rem_minmax(0,1fr)_12rem] sm:items-center">
            <span className="onboarding-choice-icon !h-8 !w-8 !rounded-[0.7rem]"><ListTree size={15} /></span>
            <div className="min-w-0">
              <input aria-label={ot('organizer.entityName', { name: entity.entityId })} value={entity.name} onChange={(event) => onUpdate(entity.entityId, { name: event.target.value })} className="onboarding-input-shell h-9 w-full min-w-0 px-3 text-sm text-[color:var(--ui-text-primary)] outline-none" />
              <div className="mt-1 truncate px-1 text-[10px] text-[color:var(--ui-text-secondary)]">{entity.entityId}</div>
            </div>
            <GlassDropdown options={roomOptions} selected={roomOptions.find((option) => option.id === entity.areaKey) ?? roomOptions[0] ?? null} onChange={(option) => onUpdate(entity.entityId, { areaKey: option.id })} ariaLabel={ot('organizer.entityRoom', { name: entity.name })} size="compact" />
          </div>
        ))}
        {hasMoreEntities ? <SetupSecondaryButton onClick={onShowMore} className="w-full">{ot('organizer.showMore')}</SetupSecondaryButton> : null}
      </div>
    </div>
  );
}
