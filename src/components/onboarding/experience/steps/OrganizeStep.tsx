// The organize step: the wizard's frame around the organizer, which edits
// Home Assistant's floors, rooms and entity names on the connection in use.
import { OnboardingOrganizer } from '../../OnboardingOrganizer';
import { WizardShell } from '../../OnboardingGlass';
import type { OnboardingOrganizerProps } from '../../organizer/useOnboardingOrganizer';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function OrganizeStep({ callApi, canManage, onBack, onComplete, onReconnect }: OnboardingOrganizerProps) {
  const ot = useOnboardingTranslator();
  return (
    <WizardShell stepIndex={3} title={ot('organize.title')} description={ot('organize.description')} onBack={onBack}>
      <OnboardingOrganizer
        callApi={callApi}
        canManage={canManage}
        onBack={onBack}
        onComplete={onComplete}
        onReconnect={onReconnect}
      />
    </WizardShell>
  );
}
