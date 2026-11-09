// The organizer's tabs: floors, rooms, entities and the review.
import { GlassSegmentSelect } from '../../ui/GlassSegmentSelect';
import { useOnboardingTranslator } from '../useOnboardingTranslator';
import type { OrganizerStep } from './organizerModel';

export function OrganizerTabs({ value, onChange }: { value: OrganizerStep; onChange: (step: OrganizerStep) => void }) {
  const ot = useOnboardingTranslator();
  const stepOptions = [
    { value: 'floors', label: ot('organizer.tab.floors') },
    { value: 'rooms', label: ot('organizer.tab.rooms') },
    { value: 'entities', label: ot('organizer.tab.entities') },
    { value: 'review', label: ot('organizer.tab.review') },
  ] as const;
  return (
    <GlassSegmentSelect<OrganizerStep>
      options={stepOptions}
      value={value}
      onChange={onChange}
      ariaLabel={ot('organizer.phaseAria')}
      optionClassName="!h-9 px-2"
    />
  );
}
