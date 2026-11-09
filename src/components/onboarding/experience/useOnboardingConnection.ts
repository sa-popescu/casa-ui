// The two ways the setup reaches Home Assistant, and which one it uses: the
// panel bridge of the page around a frame, or a direct connection to the
// address of the connection step, opened with no pasted token (so with the
// session the sign-in stored). The scan and the organizer talk to the one in
// use; the sign-in itself is in useOnboardingSignIn.
import { useEffect } from 'react';
import { useHaLiveConnection } from '../../../hooks/useHaLiveConnection';
import { useHaPanelBridgeConnection } from '../../../hooks/useHaPanelBridgeConnection';
import { useI18n } from '../../../i18n/I18nProvider';
import type { SetupJourney } from '../../../services/setupJourney';

export function useOnboardingConnection({
  hassUrl,
  isEmbedded,
  journey,
}: {
  hassUrl: string;
  isEmbedded: boolean;
  journey: SetupJourney;
}) {
  const { setHomeAssistantLocale } = useI18n();
  const connection = useHaLiveConnection({ url: hassUrl, token: '' });
  const panelConnection = useHaPanelBridgeConnection();
  useEffect(() => {
    setHomeAssistantLocale(panelConnection.isManagedByParent ? panelConnection.locale : null);
  }, [panelConnection.isManagedByParent, panelConnection.locale, setHomeAssistantLocale]);
  const panelReady =
    panelConnection.isManagedByParent && panelConnection.status === 'connected';
  // A journey stored as 'direct' is read as the panel's inside a frame.
  const usesPanelConnection = isEmbedded || journey.connectionMethod === 'panel';
  const activeConnection = usesPanelConnection ? panelConnection : connection;

  return { panelConnection, activeConnection, panelReady, usesPanelConnection };
}

export type OnboardingConnection = ReturnType<typeof useOnboardingConnection>;
export type PanelConnection = OnboardingConnection['panelConnection'];
export type ActiveConnection = OnboardingConnection['activeConnection'];
