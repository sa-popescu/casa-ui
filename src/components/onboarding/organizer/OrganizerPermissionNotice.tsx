// Shown instead of the organizer to someone who may not change Home
// Assistant's registries: why, and the way on. Nothing is read or changed.
import { AlertTriangle } from 'lucide-react';
import { SetupActionButton, SetupNotice, WizardActions } from '../OnboardingGlass';
import { useOnboardingTranslator } from '../useOnboardingTranslator';

export function OrganizerPermissionNotice({ onContinue }: { onContinue: () => void }) {
  const ot = useOnboardingTranslator();
  return (
    <>
      <SetupNotice icon={<AlertTriangle size={16} />} title={ot('organizer.permissions.title')}>
        {ot('organizer.permissions.description')}
      </SetupNotice>
      <WizardActions><SetupActionButton onClick={onContinue}>{ot('common.continue')}</SetupActionButton></WizardActions>
    </>
  );
}
