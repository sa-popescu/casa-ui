// Saves the setup journey in this browser and hands the saved copy, with its
// version and time, to the gate above the wizard (ExperienceGate), which
// shows the step it names. Every move between the wizard's steps goes through
// here.
import { saveSetupJourney, type SetupJourney } from '../../../services/setupJourney';

export function persistJourney(
  journey: Omit<SetupJourney, 'version' | 'updatedAt'>,
  onJourneyChange: (journey: SetupJourney) => void,
) {
  const next = saveSetupJourney(journey, window.localStorage);
  onJourneyChange(next);
  return next;
}
