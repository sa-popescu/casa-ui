// Looking for the home: the page around a frame is asked for Home Assistant
// through the panel bridge, and the search stays on screen for a moment even
// when the answer comes at once. On a page of its own nobody may answer, so
// the setup moves on to the address step after a short wait; inside a frame
// there is no address step and the page around it is asked again instead.
import { useEffect, useRef, useState } from 'react';
import { useEntityStates } from '../../../hooks/useHaEntities';
import type { SetupJourney } from '../../../services/setupJourney';
import { persistJourney } from './persistJourney';
import { countEntities } from './setupScanModel';
import type { PanelConnection } from './useOnboardingConnection';

const DISCOVERY_MINIMUM_VISIBLE_MS = 900;
const PANEL_DISCOVERY_TIMEOUT_MS = 5000;
const DIRECT_DISCOVERY_TIMEOUT_MS = 1400;

export function useHomeDiscovery({
  isDiscoveryPhase,
  isEmbedded,
  panelConnection,
  panelReady,
  navigateInsideApp,
  onJourneyChange,
}: {
  isDiscoveryPhase: boolean;
  isEmbedded: boolean;
  panelConnection: PanelConnection;
  panelReady: boolean;
  navigateInsideApp: (path: string) => void;
  onJourneyChange: (journey: SetupJourney) => void;
}) {
  const panelReadyRef = useRef(panelReady);
  const panelConnectRef = useRef(panelConnection.connect);
  panelReadyRef.current = panelReady;
  panelConnectRef.current = panelConnection.connect;
  const [discoveryMinimumElapsed, setDiscoveryMinimumElapsed] = useState(false);
  const detectedEntityCount = useEntityStates(countEntities, Object.is, { store: panelConnection.store });

  useEffect(() => {
    if (!isDiscoveryPhase) {
      setDiscoveryMinimumElapsed(false);
      return;
    }

    setDiscoveryMinimumElapsed(false);
    void panelConnectRef.current();
    const minimumId = window.setTimeout(
      () => setDiscoveryMinimumElapsed(true),
      DISCOVERY_MINIMUM_VISIBLE_MS,
    );
    if (isEmbedded) {
      // No address step to fall back to: the page around the frame is asked
      // again for as long as it has not answered.
      const askAgainId = window.setInterval(() => {
        if (!panelReadyRef.current) {
          void panelConnectRef.current();
        }
      }, PANEL_DISCOVERY_TIMEOUT_MS);
      return () => {
        window.clearTimeout(minimumId);
        window.clearInterval(askAgainId);
      };
    }
    const fallbackId = window.setTimeout(() => {
      if (panelReadyRef.current) {
        return;
      }
      persistJourney(
        {
          phase: 'server',
          connectionMethod: 'direct',
        },
        onJourneyChange,
      );
      navigateInsideApp('/setup?manual=1');
    }, DIRECT_DISCOVERY_TIMEOUT_MS);

    return () => {
      window.clearTimeout(minimumId);
      window.clearTimeout(fallbackId);
    };
  }, [isDiscoveryPhase, isEmbedded, navigateInsideApp, onJourneyChange]);

  return {
    /** The home is shown as found once the panel answered and the search was on screen long enough. */
    showDetectedHome: panelReady && discoveryMinimumElapsed,
    detectedEntityCount,
    detectedAreaCount: panelConnection.haAreas.length,
  };
}
