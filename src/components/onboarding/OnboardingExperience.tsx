// The first-run setup wizard: welcome, looking for the home (or the address
// and sign-in on a page of its own), the scan of Home Assistant, the existing
// configuration or the layout, the organizer, and the end. This file lays out
// the step the journey is on and wires each step's way back and forward; the
// state lives in ./experience/ (put together by useOnboardingExperience), the
// steps in ./experience/steps/ and the organizer in ./organizer/.
// ExperienceGate loads this file lazily: the wizard runs once per browser, so
// it is not part of the first download of every later start.
import { WelcomeStep } from './experience/steps/WelcomeStep';
import { DiscoveryStep } from './experience/steps/DiscoveryStep';
import { ConnectionStep } from './experience/steps/ConnectionStep';
import { ScanStep } from './experience/steps/ScanStep';
import { ExistingConfigurationStep } from './experience/steps/ExistingConfigurationStep';
import { ComposeStep } from './experience/steps/ComposeStep';
import { OrganizeStep } from './experience/steps/OrganizeStep';
import { CompleteStep } from './experience/steps/CompleteStep';
import { phaseAfterCompose } from './experience/onboardingJourneyModel';
import { useOnboardingExperience, type OnboardingExperienceProps } from './experience/useOnboardingExperience';

export function OnboardingExperience({ journey, onJourneyChange, forceConfiguration = false }: OnboardingExperienceProps) {
  const experience = useOnboardingExperience({ journey, onJourneyChange, forceConfiguration });
  const { step, signIn, panelConnection, activeConnection, discovery, scan, updateJourney } = experience;

  if (step === 'welcome') {
    return <WelcomeStep onContinue={experience.startDiscovery} />;
  }

  if (step === 'discovery') {
    return (
      <DiscoveryStep
        showDetectedHome={discovery.showDetectedHome}
        detectedUrl={panelConnection.hassUrl || window.location.origin}
        detectedEntityCount={discovery.detectedEntityCount}
        detectedAreaCount={discovery.detectedAreaCount}
        isEmbedded={experience.isEmbedded}
        onBack={() => updateJourney({
          phase: 'welcome',
          connectionMethod: undefined,
        })}
        onChooseManualConnection={experience.chooseManualConnection}
        onConfirmDetectedHome={experience.confirmDetectedHome}
      />
    );
  }

  if (step === 'connection') {
    return (
      <ConnectionStep
        hassUrl={signIn.hassUrl}
        error={signIn.error}
        forceConfiguration={forceConfiguration}
        onHassUrlChange={signIn.changeHassUrl}
        onStartSignIn={signIn.startOAuth}
        onBack={experience.leaveConnectionStep}
      />
    );
  }

  if (step === 'scan') {
    return (
      <ScanStep
        journeySummary={journey.summary}
        connectionStatus={activeConnection.status}
        connectionError={activeConnection.error}
        scanProbeError={scan.scanProbeError}
        scanStage={scan.scanStage}
        scanProgress={scan.scanProgress}
        usesPanelConnection={experience.usesPanelConnection}
        onRetry={scan.retryScan}
        onReturnToConnection={experience.returnToConnection}
        onContinue={() => updateJourney({ phase: 'compose' })}
      />
    );
  }

  if (step === 'existing' && journey.existingConfiguration) {
    return (
      <ExistingConfigurationStep
        existing={journey.existingConfiguration}
        onBack={experience.returnToConnection}
        onUse={experience.openHome}
      />
    );
  }

  if (step === 'compose') {
    return (
      <ComposeStep
        onBack={() => updateJourney({ phase: 'scan' })}
        onContinue={() => updateJourney({ phase: phaseAfterCompose(journey.summary) })}
      />
    );
  }

  if (step === 'organize') {
    return (
      <OrganizeStep
        callApi={activeConnection.callApi}
        canManage={journey.summary?.canManageHa === true}
        onBack={() => updateJourney({ phase: 'compose' })}
        onComplete={() => updateJourney({ phase: 'complete' })}
        onReconnect={experience.returnToConnection}
      />
    );
  }

  return <CompleteStep onOpenHome={experience.openHome} />;
}
