// The scan while it runs: a loader, the stage under way and the progress bar.
// When the connection or the shared configuration failed it shows why, a
// retry (unless the session needs a new sign-in) and the way back to the
// connection instead.
import { LockKeyhole, RefreshCw } from 'lucide-react';
import type { HaConnectionStatus } from '../../../../services/haConnectionState';
import { GlassLoader } from '../../../ui/GlassLoader';
import { SetupActionButton, SetupSecondaryButton } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import { hasScanConnectionFailed, scanRequiresNewAccess } from '../setupScanModel';

export function ScanProgressCard({
  connectionStatus,
  connectionError,
  scanProbeError,
  scanStage,
  scanProgress,
  usesPanelConnection,
  onRetry,
  onReturnToConnection,
}: {
  connectionStatus: HaConnectionStatus;
  connectionError: string | null;
  scanProbeError: string | null;
  scanStage: string;
  scanProgress: number;
  usesPanelConnection: boolean;
  onRetry: () => void;
  onReturnToConnection: () => void;
}) {
  const ot = useOnboardingTranslator();
  const connectionHasFailed = hasScanConnectionFailed(connectionStatus, scanProbeError);
  const requiresNewAccess = scanRequiresNewAccess(connectionStatus, usesPanelConnection);
  return (
    <div className="onboarding-card flex min-h-60 flex-col items-center justify-center p-6 text-center">
      {connectionHasFailed ? (
        <span className="onboarding-choice-icon !h-14 !w-14 !rounded-full"><LockKeyhole size={23} /></span>
      ) : (
        <GlassLoader size="md" ariaLabel={ot('scan.preparation')} />
      )}
      <div className="mt-5 text-sm font-semibold text-[color:var(--ui-text-primary)]">{requiresNewAccess ? ot('scan.expired') : connectionHasFailed ? ot('scan.interrupted') : ot('scan.preparation')}</div>
      <div className="mt-2 max-w-sm text-xs leading-5 text-[color:var(--ui-text-secondary)]">{connectionError || scanProbeError || scanStage}</div>
      {!connectionHasFailed ? (
        <div className="mt-6 w-full max-w-md">
          <div
            role="progressbar"
            aria-label={ot('scan.progressAria')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(scanProgress)}
            className="h-2 overflow-hidden rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass-soft)] p-px shadow-[inset_0_1px_3px_rgb(0_0_0/0.16)]"
          >
            <span
              className="block h-full rounded-full bg-[linear-gradient(90deg,rgb(var(--ui-accent-rgb)),rgb(var(--ui-accent-secondary-rgb)))] shadow-[0_0_16px_rgb(var(--ui-accent-rgb)/0.38)] transition-[width] duration-500 ease-out"
              style={{ width: `${scanProgress}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
            <span>{ot('scan.inProgress')}</span>
            <span className="text-[color:var(--ui-text-primary)]">{Math.round(scanProgress)}%</span>
          </div>
        </div>
      ) : null}
      {connectionHasFailed ? (
        <div className="mt-5 flex w-full max-w-sm flex-col gap-2 sm:flex-row sm:justify-center">
          {!requiresNewAccess ? <SetupSecondaryButton onClick={onRetry} className="w-full sm:w-auto"><RefreshCw size={14} /> {ot('common.retry')}</SetupSecondaryButton> : null}
          <SetupActionButton onClick={onReturnToConnection} trailingArrow={false} className="w-full sm:w-auto"><LockKeyhole size={14} /> {ot('scan.backConnection')}</SetupActionButton>
        </div>
      ) : null}
    </div>
  );
}
