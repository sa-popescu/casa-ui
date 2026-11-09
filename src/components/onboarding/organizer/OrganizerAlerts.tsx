// What went wrong in the organizer, above its tabs' content: registries that
// could not be read (with a button that reads them again) and a save that
// did not complete.
import { AlertTriangle } from 'lucide-react';
import { SetupNotice, SetupSecondaryButton } from '../OnboardingGlass';
import { useOnboardingTranslator } from '../useOnboardingTranslator';

export function OrganizerAlerts({
  loadError,
  saveError,
  onRetryLoad,
}: {
  loadError: string;
  saveError: string;
  onRetryLoad: () => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <>
      {loadError ? (
        <div className="mt-4">
          <SetupNotice icon={<AlertTriangle size={16} />} tone="danger">{loadError}</SetupNotice>
          <div className="mt-3 flex justify-end">
            <SetupSecondaryButton onClick={onRetryLoad} className="w-full sm:w-auto">
              {ot('organizer.retryRead')}
            </SetupSecondaryButton>
          </div>
        </div>
      ) : null}
      {saveError ? <div className="mt-4"><SetupNotice icon={<AlertTriangle size={16} />} tone="danger">{saveError}</SetupNotice></div> : null}
    </>
  );
}
