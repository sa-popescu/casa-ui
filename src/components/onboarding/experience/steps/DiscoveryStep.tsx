// The first step: looking for the home through the page around a frame, then
// the home found, with what it holds and the button that uses it. A page of
// its own also offers the manual connection; a frame has no other way in.
import { Check, Server, ShieldCheck } from 'lucide-react';
import { GlassLoader } from '../../../ui/GlassLoader';
import {
  SetupActionButton,
  SetupNotice,
  SetupSecondaryButton,
  WizardActions,
  WizardShell,
} from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function DiscoveryStep({
  showDetectedHome,
  detectedUrl,
  detectedEntityCount,
  detectedAreaCount,
  isEmbedded,
  onBack,
  onChooseManualConnection,
  onConfirmDetectedHome,
}: {
  showDetectedHome: boolean;
  detectedUrl: string;
  detectedEntityCount: number;
  detectedAreaCount: number;
  isEmbedded: boolean;
  onBack: () => void;
  onChooseManualConnection: () => void;
  onConfirmDetectedHome: () => void;
}) {
  const ot = useOnboardingTranslator();
  return (
    <WizardShell
      stepIndex={0}
      title={showDetectedHome ? ot('discovery.found.title') : ot('discovery.search.title')}
      description={
        showDetectedHome
          ? ot('discovery.found.description')
          : ot('discovery.search.description')
      }
      onBack={onBack}
    >
      <div className="onboarding-card p-5 sm:p-6">
        {showDetectedHome ? (
          <>
            <div className="flex items-start gap-4">
              <span className="onboarding-choice-icon !h-12 !w-12 !rounded-full">
                <Server size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
                  {ot('discovery.connected')}
                </div>
                <div className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">
                  {detectedUrl}
                </div>
              </div>
              <span className="onboarding-pill shrink-0 gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[color:var(--ui-text-primary)]">
                <Check size={13} />
                {ot('discovery.verified')}
              </span>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="onboarding-card p-3.5">
                <div className="text-xl font-semibold text-[color:var(--ui-text-primary)]">{detectedEntityCount}</div>
                <div className="mt-1 text-[11px] text-[color:var(--ui-text-secondary)]">{ot('discovery.entities')}</div>
              </div>
              <div className="onboarding-card p-3.5">
                <div className="text-xl font-semibold text-[color:var(--ui-text-primary)]">{detectedAreaCount}</div>
                <div className="mt-1 text-[11px] text-[color:var(--ui-text-secondary)]">{ot('discovery.rooms')}</div>
              </div>
            </div>
            <div className="mt-4">
              <SetupNotice icon={<ShieldCheck size={16} />} title={ot('discovery.session.title')}>
                {ot('discovery.session.description')}
              </SetupNotice>
            </div>
          </>
        ) : (
          <div className="flex min-h-56 flex-col items-center justify-center text-center">
            <GlassLoader
              size="md"
              label={ot('discovery.loading.label')}
              description={ot('discovery.loading.description')}
            />
          </div>
        )}
      </div>
      <WizardActions>
        {isEmbedded ? null : (
          <SetupSecondaryButton onClick={onChooseManualConnection}>
            {ot('discovery.manual')}
          </SetupSecondaryButton>
        )}
        {showDetectedHome ? (
          <SetupActionButton onClick={onConfirmDetectedHome}>{ot('discovery.use')}</SetupActionButton>
        ) : null}
      </WizardActions>
    </WizardShell>
  );
}
