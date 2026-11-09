// Where the setup journey stands, worked out from what is stored: the phase
// the wizard shows, whether it is still looking for the home, which step a
// phase opens and where the layout step leads. Plain functions with no React
// and no storage, so the rules of the journey can be read and tested apart
// from the screens.
import type { SetupJourney, SetupPhase, SetupScanSummary } from '../../../services/setupJourney';

/** The screens of the wizard, one step component each. */
export type OnboardingStep =
  | 'welcome'
  | 'discovery'
  | 'connection'
  | 'scan'
  | 'existing'
  | 'compose'
  | 'organize'
  | 'complete';

/**
 * The phase the wizard shows for the stored one. A finished journey opened to
 * configure the connection again starts over at the panel's discovery or at
 * the address step.
 */
export function resolveOnboardingPhase({
  phase,
  forceConfiguration,
  isEmbedded,
  usesPanelConnection,
}: {
  phase: SetupPhase;
  forceConfiguration: boolean;
  isEmbedded: boolean;
  usesPanelConnection: boolean;
}): SetupPhase {
  const requestedPhase =
    forceConfiguration && phase === 'done'
      ? usesPanelConnection
        ? 'discover'
        : 'server'
      : phase;
  // The address and sign-in steps are a page's own. A frame that finds a
  // journey left on one of them goes back to looking for the page around it.
  return isEmbedded && (requestedPhase === 'server' || requestedPhase === 'authorize') ? 'discover' : requestedPhase;
}

export function isDiscoveryPhase(phase: SetupPhase) {
  return phase === 'discover' || phase === 'detected';
}

/**
 * Whether a stored scan summary can be shown as it is. One with entities but
 * no group or domain counts cannot be shown by group, so the scan runs again;
 * an empty home has nothing to group and is shown as it is.
 */
export function hasCategorizedSetupSummary(summary: SetupScanSummary | undefined) {
  if (!summary) return false;
  if (summary.entities === 0) return true;
  const groupCount = Object.values(summary.groups ?? {}).reduce((total, count) => total + count, 0);
  const domainCount = Object.values(summary.domains ?? {}).reduce((total, count) => total + count, 0);
  return groupCount > 0 || domainCount > 0;
}

/**
 * The step a phase opens. 'existing' without the configuration it found ends
 * on the last step, like 'complete' and 'done'.
 */
export function resolveOnboardingStep(
  phase: SetupPhase,
  journey: Pick<SetupJourney, 'existingConfiguration'>,
): OnboardingStep {
  if (phase === 'welcome') return 'welcome';
  if (isDiscoveryPhase(phase)) return 'discovery';
  if (phase === 'server' || phase === 'authorize') return 'connection';
  if (phase === 'scan') return 'scan';
  if (phase === 'existing' && journey.existingConfiguration) return 'existing';
  if (phase === 'compose') return 'compose';
  if (phase === 'organize') return 'organize';
  return 'complete';
}

/** Only someone who may change Home Assistant is offered the organizer after the layout step. */
export function phaseAfterCompose(summary: SetupScanSummary | undefined): SetupPhase {
  return summary?.canManageHa ? 'organize' : 'complete';
}
