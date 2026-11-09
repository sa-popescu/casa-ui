// The setup wizard's state, put together: the sign-in, the connection in use,
// the phase and step the stored journey resolves to, the discovery of the
// home and the scan, and the moves between steps that are more than a change
// of phase. OnboardingExperience lays out the step this returns.
import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { isPanelRuntime } from '../../../services/runtimeMode';
import type { SetupJourney } from '../../../services/setupJourney';
import { useOnboardingTranslator } from '../useOnboardingTranslator';
import { isDiscoveryPhase, resolveOnboardingPhase, resolveOnboardingStep } from './onboardingJourneyModel';
import { persistJourney } from './persistJourney';
import { useHomeDiscovery } from './useHomeDiscovery';
import { useHomeScan } from './useHomeScan';
import { useOnboardingConnection } from './useOnboardingConnection';
import { useOnboardingSignIn } from './useOnboardingSignIn';

export type OnboardingExperienceProps = {
  journey: SetupJourney;
  onJourneyChange: (journey: SetupJourney) => void;
  forceConfiguration?: boolean;
};

export function useOnboardingExperience({ journey, onJourneyChange, forceConfiguration = false }: OnboardingExperienceProps) {
  const ot = useOnboardingTranslator();
  const navigate = useNavigate();
  // Inside a frame the setup has one way in, the page around it: it offers no
  // address step, starts and finishes no sign-in, and leaves the session in
  // storage alone. That session is not the frame's (see runtimeMode.ts).
  const isEmbedded = useMemo(isPanelRuntime, []);
  const navigateInsideApp = useCallback(
    (path: string) => {
      if (!isEmbedded) {
        navigate(path, { replace: true });
      }
    },
    [isEmbedded, navigate],
  );
  const signIn = useOnboardingSignIn({
    journey,
    isEmbedded,
    forceConfiguration,
    navigateInsideApp,
    onJourneyChange,
    ot,
  });
  const { hassUrl, setHassUrl } = signIn;
  const { panelConnection, activeConnection, panelReady, usesPanelConnection } = useOnboardingConnection({
    hassUrl,
    isEmbedded,
    journey,
  });
  const effectivePhase = resolveOnboardingPhase({
    phase: journey.phase,
    forceConfiguration,
    isEmbedded,
    usesPanelConnection,
  });
  const discovery = useHomeDiscovery({
    isDiscoveryPhase: isDiscoveryPhase(effectivePhase),
    isEmbedded,
    panelConnection,
    panelReady,
    navigateInsideApp,
    onJourneyChange,
  });
  const scan = useHomeScan({
    effectivePhase,
    journey,
    activeConnection,
    panelConnection,
    usesPanelConnection,
    hassUrl,
    onJourneyChange,
    ot,
  });

  const updateJourney = (patch: Partial<SetupJourney>) => {
    persistJourney(
      {
        ...journey,
        ...patch,
        phase: patch.phase ?? journey.phase,
      },
      onJourneyChange,
    );
  };

  const returnToConnection = () => {
    activeConnection.disconnect();
    if (usesPanelConnection) {
      signIn.clearErrors();
      scan.stopScan();
      persistJourney(
        {
          phase: 'discover',
          hassUrl: panelConnection.hassUrl,
          connectionMethod: 'panel',
        },
        onJourneyChange,
      );
      navigateInsideApp('/setup?panel=1');
      return;
    }
    // Not reached inside a frame, where the connection is always the panel's:
    // the stored session is forgotten by a page of its own only.
    signIn.forgetStoredSession();
    signIn.clearErrors();
    scan.stopScan();
    persistJourney({ phase: 'server', hassUrl, connectionMethod: 'direct' }, onJourneyChange);
    navigateInsideApp('/setup?reconnect=1');
  };

  const startDiscovery = () => {
    persistJourney({
      phase: 'discover',
      connectionMethod: isEmbedded ? 'panel' : 'direct',
    }, onJourneyChange);
    navigateInsideApp('/setup');
  };

  const chooseManualConnection = () => {
    if (isEmbedded) return;
    panelConnection.disconnect();
    persistJourney(
      {
        phase: 'server',
        connectionMethod: 'direct',
      },
      onJourneyChange,
    );
    navigateInsideApp('/setup?manual=1');
  };

  const confirmDetectedHome = () => {
    const detectedUrl = panelConnection.hassUrl || window.location.origin;
    setHassUrl(detectedUrl);
    persistJourney(
      {
        phase: 'scan',
        hassUrl: detectedUrl,
        connectionMethod: 'panel',
      },
      onJourneyChange,
    );
    navigateInsideApp('/setup');
  };

  const leaveConnectionStep = () => {
    if (forceConfiguration) {
      navigateInsideApp('/home');
      return;
    }
    updateJourney({ phase: 'welcome' });
  };

  // Both the existing configuration and the last step end the setup here.
  const openHome = () => {
    persistJourney({
      ...journey,
      phase: 'done',
    }, onJourneyChange);
    navigateInsideApp('/home');
  };

  return {
    step: resolveOnboardingStep(effectivePhase, journey),
    isEmbedded,
    signIn,
    panelConnection,
    activeConnection,
    usesPanelConnection,
    discovery,
    scan,
    updateJourney,
    returnToConnection,
    startDiscovery,
    chooseManualConnection,
    confirmDetectedHome,
    leaveConnectionStep,
    openHome,
  };
}
