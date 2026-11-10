// Reading the home once the setup is connected. The scan first asks whether
// Casa UI is already set up in this Home Assistant (the shared configuration):
// if it is, the journey moves to the step that offers it. Otherwise it reads
// the registries and counts them into the summary the scan step shows. The
// progress bar creeps forward while the requests run, and the stage line says
// which part is under way.
import { useEffect, useRef, useState } from 'react';
import type { SetupJourney, SetupPhase } from '../../../services/setupJourney';
import type { OnboardingTranslator } from '../useOnboardingTranslator';
import { hasCategorizedSetupSummary } from './onboardingJourneyModel';
import { persistJourney } from './persistJourney';
import {
  buildSetupScanSummary,
  countRegistryEntries,
  sharedConfigurationErrorKey,
  summarizeExistingConfiguration,
} from './setupScanModel';
import { probeSharedHouseConfiguration, settleSetupRequest } from './setupScanRequests';
import type { ActiveConnection, PanelConnection } from './useOnboardingConnection';

export function useHomeScan({
  effectivePhase,
  journey,
  activeConnection,
  panelConnection,
  usesPanelConnection,
  hassUrl,
  onJourneyChange,
  ot,
}: {
  effectivePhase: SetupPhase;
  journey: SetupJourney;
  activeConnection: ActiveConnection;
  panelConnection: PanelConnection;
  usesPanelConnection: boolean;
  hassUrl: string;
  onJourneyChange: (journey: SetupJourney) => void;
  ot: OnboardingTranslator;
}) {
  const [scanBusy, setScanBusy] = useState(false);
  const [scanProgress, setScanProgress] = useState(8);
  const [scanStage, setScanStage] = useState(() => ot('scan.stage.secure'));
  const [scanProbeError, setScanProbeError] = useState<string | null>(null);
  const [scanRetryKey, setScanRetryKey] = useState(0);
  // Both are stable useCallback functions of a connection object that is new on
  // every render, so the effects below depend on them, not on the object.
  const connectActive = activeConnection.connect;
  const callActiveApi = activeConnection.callApi;
  // The scan reads the states once, from the store, when it runs.
  const activeStoreRef = useRef(activeConnection.store);
  const latestHaAreasRef = useRef(activeConnection.haAreas);
  activeStoreRef.current = activeConnection.store;
  latestHaAreasRef.current = activeConnection.haAreas;

  useEffect(() => {
    if (!scanBusy) return;
    const progressId = window.setInterval(() => {
      setScanProgress((current) => (current < 88 ? Math.min(88, current + 2) : current));
    }, 450);
    return () => window.clearInterval(progressId);
  }, [scanBusy]);

  useEffect(() => {
    if (
      effectivePhase !== 'scan' ||
      hasCategorizedSetupSummary(journey.summary) ||
      activeConnection.status !== 'disconnected'
    ) return;
    const startId = window.setTimeout(() => {
      void connectActive();
    }, 0);
    return () => {
      window.clearTimeout(startId);
    };
  }, [activeConnection.status, connectActive, effectivePhase, journey.summary]);

  useEffect(() => {
    if (
      effectivePhase !== 'scan' ||
      hasCategorizedSetupSummary(journey.summary) ||
      activeConnection.status !== 'connected'
    ) return;
    setScanBusy(true);
    setScanProbeError(null);
    setScanProgress(12);
    setScanStage(ot('scan.stage.sharedSearch'));
    let cancelled = false;
    const scan = async () => {
      const sharedConfiguration = await probeSharedHouseConfiguration(callActiveApi);
      if (cancelled) return;
      if (sharedConfiguration.status === 'found') {
        const { document } = sharedConfiguration;
        setScanProgress(100);
        setScanStage(ot('scan.stage.sharedFound'));
        persistJourney({
          phase: 'existing',
          hassUrl: usesPanelConnection ? panelConnection.hassUrl : hassUrl,
          connectionMethod: usesPanelConnection ? 'panel' : 'direct',
          existingConfiguration: summarizeExistingConfiguration(document),
        }, onJourneyChange);
        setScanBusy(false);
        return;
      }
      if (
        sharedConfiguration.status === 'invalid' ||
        sharedConfiguration.status === 'unavailable' ||
        sharedConfiguration.status === 'integration_missing'
      ) {
        setScanProbeError(ot(sharedConfigurationErrorKey(sharedConfiguration.status)));
        setScanBusy(false);
        return;
      }

      setScanProgress((current) => Math.max(current, 18));
      setScanStage(ot('scan.stage.registries'));
      const [currentUserPayload, entityRegistryDisplay, deviceRegistryDisplay, areaRegistry] = await Promise.all([
        settleSetupRequest(callActiveApi<unknown>({ type: 'auth/current_user' }, { reportError: false })),
        settleSetupRequest(callActiveApi<unknown>({ type: 'config/entity_registry/list_for_display' }, { reportError: false })),
        settleSetupRequest(callActiveApi<unknown>({ type: 'config/device_registry/list_for_display' }, { reportError: false })),
        settleSetupRequest(callActiveApi<unknown>({ type: 'config/area_registry/list' }, { reportError: false })),
      ]);
      if (cancelled) return;
      setScanProgress((current) => Math.max(current, 58));
      setScanStage(ot('scan.stage.verification'));
      const [entityRegistry, deviceRegistry] = await Promise.all([
        countRegistryEntries(entityRegistryDisplay, 'entities') > 0
          ? Promise.resolve(entityRegistryDisplay)
          : settleSetupRequest(callActiveApi<unknown>({ type: 'config/entity_registry/list' }, { reportError: false })),
        countRegistryEntries(deviceRegistryDisplay, 'devices') > 0
          ? Promise.resolve(deviceRegistryDisplay)
          : settleSetupRequest(callActiveApi<unknown>({ type: 'config/device_registry/list' }, { reportError: false })),
      ]);
      if (cancelled) return;
      setScanProgress((current) => Math.max(current, 82));
      setScanStage(ot('scan.stage.classification'));
      const summary = buildSetupScanSummary({
        currentUserPayload,
        entityRegistry,
        deviceRegistry,
        areaRegistry,
        entityEntries: Object.entries(activeStoreRef.current.getSnapshot()),
        knownAreaCount: latestHaAreasRef.current.length,
      });
      setScanProgress(100);
      setScanStage(ot('scan.stage.complete'));
      persistJourney({
        phase: 'scan',
        hassUrl: usesPanelConnection ? panelConnection.hassUrl : hassUrl,
        connectionMethod: usesPanelConnection ? 'panel' : 'direct',
        summary,
      }, onJourneyChange);
      setScanBusy(false);
    };
    const scanId = window.setTimeout(() => void scan(), 0);
    return () => {
      window.clearTimeout(scanId);
      cancelled = true;
      // A scan cut short (the connection dropped, the step was left) is no
      // longer running: without this the progress kept counting for nothing.
      setScanBusy(false);
    };
  }, [
    activeConnection.status,
    callActiveApi,
    effectivePhase,
    hassUrl,
    journey.summary,
    onJourneyChange,
    ot,
    panelConnection.hassUrl,
    scanRetryKey,
    usesPanelConnection,
  ]);

  // A shared configuration that could not be read is asked for again on the
  // same connection; a connection that dropped is opened again.
  const retryScan = () => {
    if (scanProbeError && activeConnection.status === 'connected') {
      setScanProbeError(null);
      setScanRetryKey((current) => current + 1);
      return;
    }
    void activeConnection.connect();
  };

  const stopScan = () => setScanBusy(false);

  return { scanProgress, scanStage, scanProbeError, retryScan, stopScan };
}
