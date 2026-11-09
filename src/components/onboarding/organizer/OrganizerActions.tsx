// The organizer's buttons: back (to the layout step from the first tab), a
// full reconnection when the registries could not be read, and continue, or
// on the review tab the confirmation that saves.
import { SetupActionButton, SetupSecondaryButton, WizardActions } from '../OnboardingGlass';
import { useOnboardingTranslator } from '../useOnboardingTranslator';

export function OrganizerActions({
  isFirstStep,
  isReviewStep,
  saving,
  totalChanges,
  showReconnect,
  onPrevious,
  onNext,
  onReconnect,
  onApply,
}: {
  isFirstStep: boolean;
  isReviewStep: boolean;
  saving: boolean;
  totalChanges: number;
  showReconnect: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onReconnect: () => void;
  onApply: () => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <WizardActions>
      <SetupSecondaryButton onClick={onPrevious} disabled={saving}>{isFirstStep ? ot('organizer.backLayout') : ot('common.back')}</SetupSecondaryButton>
      {showReconnect ? <SetupSecondaryButton onClick={onReconnect} disabled={saving}>{ot('connection.reconnect.title')}</SetupSecondaryButton> : null}
      {isReviewStep ? <SetupActionButton onClick={onApply} disabled={saving}>{saving ? ot('organizer.applying') : totalChanges > 0 ? ot('organizer.confirm') : ot('organizer.complete')}</SetupActionButton> : <SetupActionButton onClick={onNext}>{ot('common.continue')}</SetupActionButton>}
    </WizardActions>
  );
}
