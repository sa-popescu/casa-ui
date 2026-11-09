// The organizer while it reads the floor, area, entity and device registries.
import { GlassLoader } from '../../ui/GlassLoader';
import { useOnboardingTranslator } from '../useOnboardingTranslator';

export function OrganizerLoading() {
  const ot = useOnboardingTranslator();
  return (
    <div className="onboarding-card flex min-h-64 flex-col items-center justify-center p-6 text-center">
      <GlassLoader
        size="lg"
        label={ot('organizer.loading')}
        description={ot('organizer.loadingDescription')}
      />
    </div>
  );
}
