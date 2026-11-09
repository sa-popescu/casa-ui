// The analysis step: the scan under way (or the way out when it failed), then
// the summary of what it found. useHomeScan runs the scan; this only shows it.
import type { HaConnectionStatus } from '../../../../services/haConnectionState';
import type { SetupScanSummary } from '../../../../services/setupJourney';
import { WizardShell } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import { hasCategorizedSetupSummary } from '../onboardingJourneyModel';
import { ScanProgressCard } from './ScanProgressCard';
import { ScanSummaryView } from './ScanSummaryView';

export function ScanStep({
  journeySummary,
  connectionStatus,
  connectionError,
  scanProbeError,
  scanStage,
  scanProgress,
  usesPanelConnection,
  onRetry,
  onReturnToConnection,
  onContinue,
}: {
  journeySummary: SetupScanSummary | undefined;
  connectionStatus: HaConnectionStatus;
  connectionError: string | null;
  scanProbeError: string | null;
  scanStage: string;
  scanProgress: number;
  usesPanelConnection: boolean;
  onRetry: () => void;
  onReturnToConnection: () => void;
  onContinue: () => void;
}) {
  const ot = useOnboardingTranslator();
  const summary = hasCategorizedSetupSummary(journeySummary) ? journeySummary : undefined;
  return (
    <WizardShell stepIndex={1} title={summary ? ot('scan.found', { name: summary.userName ? `, ${summary.userName}` : '' }) : ot('scan.preparing')} description={summary ? ot('scan.summaryDescription') : ot('scan.preparingDescription')}>
      {!summary ? (
        <ScanProgressCard
          connectionStatus={connectionStatus}
          connectionError={connectionError}
          scanProbeError={scanProbeError}
          scanStage={scanStage}
          scanProgress={scanProgress}
          usesPanelConnection={usesPanelConnection}
          onRetry={onRetry}
          onReturnToConnection={onReturnToConnection}
        />
      ) : (
        <ScanSummaryView summary={summary} onContinue={onContinue} />
      )}
    </WizardShell>
  );
}
